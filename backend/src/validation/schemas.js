const { z } = require("zod");

const objectId = z.string().regex(/^[a-f\d]{24}$/i, "must be a valid id");
const latitude = z.number().min(-90).max(90);
const longitude = z.number().min(-180).max(180);
const coordinate = z.object({ latitude, longitude });
const phone = z.string().trim().regex(/^\+?[0-9 ()\-]{7,20}$/, "must be a valid phone number");
const riskLevel = z.enum(["LOWER", "MODERATE", "ELEVATED", "HIGH", "UNKNOWN"]);

const step = z.object({
  instruction: z.string().max(300),
  maneuver: z.string().max(40),
  roadName: z.string().max(200).optional().default(""),
  distanceMeters: z.number().min(0).optional(),
  durationSeconds: z.number().min(0).optional(),
  startLocation: coordinate.optional(),
  endLocation: coordinate.optional(),
});

const routesRequest = z.object({
  source: coordinate,
  destination: coordinate,
  hour: z.number().int().min(0).max(23).optional(),
  departureTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "use HH:MM").optional(),
  travelMode: z.enum(["DRIVE", "WALK"]).default("DRIVE"),
});

const geocodeQuery = z.object({ address: z.string().trim().min(2).max(200) });

const journeyCreate = z.object({
  source: coordinate.extend({ address: z.string().max(300).optional() }),
  destination: coordinate.extend({ address: z.string().max(300).optional() }),
  travelMode: z.enum(["DRIVE", "WALK"]).default("DRIVE"),
  selectedRouteId: z.string().max(40).optional(),
  routeName: z.string().max(60).optional(),
  safetyScore: z.number().min(0).max(100).nullable().optional(),
  riskLevel: riskLevel.optional(),
  distanceMeters: z.number().min(0).optional(),
  durationSeconds: z.number().min(0).optional(),
  encodedPolyline: z.string().max(400000).optional(),
  steps: z.array(step).max(500).optional(),
});

const journeyUpdate = z
  .object({
    status: z.enum(["active", "completed", "cancelled"]).optional(),
    selectedRouteId: z.string().max(40).optional(),
    routeName: z.string().max(60).optional(),
    safetyScore: z.number().min(0).max(100).nullable().optional(),
    riskLevel: riskLevel.optional(),
    distanceMeters: z.number().min(0).optional(),
    durationSeconds: z.number().min(0).optional(),
    encodedPolyline: z.string().max(400000).optional(),
    steps: z.array(step).max(500).optional(),
  })
  .refine((v) => Object.keys(v).length > 0, "nothing to update");

const feedbackCreate = z.object({
  journeyId: objectId.optional(),
  roadName: z.string().trim().max(200).optional(),
  turnIndex: z.number().int().min(0).max(1000).optional(),
  maneuver: z.string().max(40).optional(),
  safetyScore: z.number().int().min(1).max(5),
  safetyLevel: z.enum(["safe", "moderate", "unsafe"]).optional(),
  lighting: z.enum(["well_lit", "dim", "dark", "unknown"]).optional(),
  roadCondition: z.enum(["good", "moderate", "poor", "under_construction"]).optional(),
  crowdLevel: z.enum(["crowded", "moderate", "isolated"]).optional(),
  tags: z.array(z.string().max(40)).max(10).optional(),
  comment: z.string().trim().max(500).optional(),
  mediaUri: z.string().max(500).optional(),
  photos: z.array(z.string().max(500)).max(5).optional(),
  location: coordinate,
});

const listQuery = z.object({
  limit: z.coerce.number().int().min(1).max(200).default(20),
  roadName: z.string().max(200).optional(),
  category: z.string().max(40).optional(),
  status: z.string().max(30).optional(),
});

const INCIDENT_CATEGORIES = ["harassment", "poor_lighting", "unsafe_area", "suspicious_activity", "other"];

const incidentCreate = z.object({
  category: z.enum(INCIDENT_CATEGORIES),
  description: z.string().trim().max(1000).optional(),
  location: coordinate,
  occurredAt: z.coerce.date().max(new Date(Date.now() + 5 * 60_000), "cannot be in the future").optional(),
  photos: z.array(z.string().max(500)).max(5).optional(),
});

const incidentReview = z.object({
  verificationStatus: z.enum(["pending", "under_review", "verified", "rejected"]),
});

const sosCreate = z.object({
  location: coordinate.extend({ accuracyMeters: z.number().min(0).max(100000).optional() }),
  journeyId: objectId.optional(),
  message: z.string().trim().max(300).optional(),
});

const sosUpdate = z
  .object({
    status: z.enum(["cancelled", "resolved"]).optional(),
    location: coordinate.extend({ accuracyMeters: z.number().min(0).max(100000).optional() }).optional(),
  })
  .refine((v) => v.status || v.location, "nothing to update");

const contactCreate = z.object({
  name: z.string().trim().min(1).max(100),
  phone: phone.optional(),
  phoneNumber: phone.optional(),
  relationship: z.string().trim().max(50).optional(),
  enabled: z.boolean().optional(),
}).refine((v) => v.phone || v.phoneNumber, "phone number is required");

const contactUpdate = z.object({
  name: z.string().trim().min(1).max(100).optional(),
  phone: phone.optional(),
  phoneNumber: phone.optional(),
  relationship: z.string().trim().max(50).optional(),
  enabled: z.boolean().optional(),
});

const authSync = z.object({
  name: z.string().trim().max(100).optional(),
  displayName: z.string().trim().max(100).optional(),
  phone: phone.optional(),
  phoneNumber: phone.optional(),
});

const deviceToken = z.object({ token: z.string().min(10).max(4096) });

const locationUpdate = z.object({
  journeyId: objectId,
  latitude,
  longitude,
  accuracy: z.number().min(0).max(100000).optional(),
});

const heatmapQuery = z
  .object({
    minLat: z.coerce.number().min(-90).max(90),
    maxLat: z.coerce.number().min(-90).max(90),
    minLng: z.coerce.number().min(-180).max(180),
    maxLng: z.coerce.number().min(-180).max(180),
    stepMeters: z.coerce.number().min(100).max(3000).default(300),
    hour: z.coerce.number().int().min(0).max(23).optional(),
    travelMode: z.enum(["DRIVE", "WALK"]).default("DRIVE"),
  })
  .refine((v) => v.minLat < v.maxLat && v.minLng < v.maxLng, "bounding box is empty");

const idParam = z.object({ id: objectId });

module.exports = {
  routesRequest, geocodeQuery, journeyCreate, journeyUpdate, feedbackCreate, listQuery,
  incidentCreate, incidentReview, sosCreate, sosUpdate, contactCreate, contactUpdate,
  authSync, deviceToken, locationUpdate, heatmapQuery, idParam, INCIDENT_CATEGORIES,
};

const photoUpload = z.object({
  imageBase64: z.string().min(100, "image is required").max(8_500_000, "image is too large"),
  location: coordinate,
  caption: z.string().trim().max(200).optional(),
  roadName: z.string().trim().max(200).optional(),
});

const photosAlongRoute = z.object({
  encodedPolyline: z.string().min(5).max(400000),
  maxDistanceMeters: z.number().min(20).max(300).default(100),
});

const photoReview = z.object({ status: z.enum(["approved", "rejected"]) });

module.exports = { ...module.exports, photoUpload, photosAlongRoute, photoReview };
