const Photo = require("../models/Photo");
const User = require("../models/User");
const ApiError = require("../utils/ApiError");
const asyncHandler = require("../utils/asyncHandler");
const { processUpload } = require("../services/photo.service");
const { decodePolyline } = require("../utils/polyline");
const { boundingBox, nearestOnPolyline } = require("../utils/geo");

const maxPhotos = () => Number(process.env.MAX_PHOTOS) || 3000; // protects the free 512 MB Atlas tier
const FLAGS_TO_HIDE = 3;

const meta = (p) => ({
  _id: p._id,
  roadName: p.roadName,
  caption: p.caption,
  status: p.status,
  location: { latitude: p.location.coordinates[1], longitude: p.location.coordinates[0] },
  createdAt: p.createdAt,
  thumbUrl: `/api/photos/${p._id}/thumb`,
  imageUrl: `/api/photos/${p._id}/image`,
});

const upload = asyncHandler(async (req, res) => {
  if ((await Photo.estimatedDocumentCount()) >= maxPhotos()) {
    throw new ApiError(507, "Photo storage is full right now. Please try again later.");
  }
  const processed = await processUpload(req.body.imageBase64);
  const photo = await Photo.create({
    owner: req.user._id,
    location: { type: "Point", coordinates: [req.body.location.longitude, req.body.location.latitude] },
    roadName: req.body.roadName,
    caption: req.body.caption,
    status: "pending",
    ...processed,
  });
  res.status(201).json({
    success: true,
    message: "Thank you! Your photo will appear on the map after a reviewer approves it.",
    photo: meta(photo),
  });
});

const mine = asyncHandler(async (req, res) => {
  const photos = await Photo.find({ owner: req.user._id }).sort({ createdAt: -1 }).limit(50);
  res.json({ success: true, count: photos.length, photos: photos.map(meta) });
});

/** Approved photos within `maxDistanceMeters` of a route, ordered by position along the route. */
const alongRoute = asyncHandler(async (req, res) => {
  const route = decodePolyline(req.body.encodedPolyline);
  if (route.length < 2) throw new ApiError(400, "The route geometry is not valid.");
  const bb = boundingBox(route, req.body.maxDistanceMeters);

  const candidates = await Photo.find({
    status: "approved",
    location: { $geoWithin: { $box: [[bb.minLng, bb.minLat], [bb.maxLng, bb.maxLat]] } },
  })
    .limit(300)
    .select("-flags");

  const found = [];
  for (const photo of candidates) {
    const point = { latitude: photo.location.coordinates[1], longitude: photo.location.coordinates[0] };
    const near = nearestOnPolyline(route, point, 0, route.length);
    if (near.distanceMeters <= req.body.maxDistanceMeters) {
      found.push({ ...meta(photo), alongRouteIndex: near.index, distanceMeters: Math.round(near.distanceMeters) });
    }
  }
  found.sort((a, b) => a.alongRouteIndex - b.alongRouteIndex);
  res.json({ success: true, count: Math.min(found.length, 40), photos: found.slice(0, 40) });
});

async function viewerFor(req) {
  if (!req.firebaseUser) return null;
  return User.findOne({ firebaseUid: req.firebaseUser.uid }).select("_id role").lean();
}

function serveBinary(field) {
  return asyncHandler(async (req, res) => {
    const photo = await Photo.findById(req.params.id).select(`status owner ${field}`);
    if (!photo) throw new ApiError(404, "Photo not found.");

    if (photo.status !== "approved") {
      // Pending/rejected photos are visible only to their owner and to reviewers
      const viewer = await viewerFor(req);
      const allowed = viewer && (String(viewer._id) === String(photo.owner) || ["admin", "responder"].includes(viewer.role));
      if (!allowed) throw new ApiError(404, "Photo not found.");
    }
    res.set({
      "Content-Type": photo[field].contentType,
      "Cache-Control": photo.status === "approved" ? "public, max-age=86400" : "private, no-store",
      "X-Content-Type-Options": "nosniff",
    });
    res.end(photo[field].data);
  });
}

const flag = asyncHandler(async (req, res) => {
  const photo = await Photo.findOneAndUpdate(
    { _id: req.params.id, status: "approved" },
    { $addToSet: { flags: req.user._id } },
    { returnDocument: "after" },
  ).select("flags status");
  if (!photo) throw new ApiError(404, "Photo not found.");
  // Enough independent reports hide the photo until a reviewer looks at it again
  if (photo.flags.length >= FLAGS_TO_HIDE) {
    await Photo.updateOne({ _id: photo._id }, { status: "pending" });
  }
  res.json({ success: true, message: "Thanks. We will review this photo." });
});

const remove = asyncHandler(async (req, res) => {
  const photo = await Photo.findById(req.params.id).select("owner");
  if (!photo) throw new ApiError(404, "Photo not found.");
  const isOwner = String(photo.owner) === String(req.user._id);
  if (!isOwner && !["admin", "responder"].includes(req.user.role)) throw new ApiError(404, "Photo not found.");
  await photo.deleteOne();
  res.json({ success: true });
});

const reviewQueue = asyncHandler(async (req, res) => {
  const status = req.valid.query.status || "pending";
  const photos = await Photo.find({ status }).sort({ createdAt: 1 }).limit(req.valid.query.limit);
  res.json({ success: true, count: photos.length, photos: photos.map((p) => ({ ...meta(p), flags: p.flags.length })) });
});

const review = asyncHandler(async (req, res) => {
  const photo = await Photo.findByIdAndUpdate(
    req.params.id,
    { status: req.body.status, reviewedBy: req.user._id, reviewedAt: new Date(), flags: [] },
    { returnDocument: "after" },
  );
  if (!photo) throw new ApiError(404, "Photo not found.");
  res.json({ success: true, photo: meta(photo) });
});

module.exports = {
  upload, mine, alongRoute,
  image: serveBinary("image"), thumb: serveBinary("thumb"),
  flag, remove, reviewQueue, review,
};
