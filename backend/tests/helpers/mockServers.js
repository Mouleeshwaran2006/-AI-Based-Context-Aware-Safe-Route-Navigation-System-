/** Local stand-ins for OSRM, Nominatim and the AI service so tests need no internet. */
const http = require("node:http");
const { encodePolyline } = require("../../src/utils/polyline");

function line(a, b, n = 20, bend = 0) {
  return Array.from({ length: n + 1 }, (_, i) => ({
    latitude: a.latitude + (b.latitude - a.latitude) * (i / n) + bend * Math.sin(Math.PI * (i / n)),
    longitude: a.longitude + (b.longitude - a.longitude) * (i / n),
  }));
}

function osrmRoute(points) {
  return {
    distance: 5200,
    duration: 900,
    geometry: encodePolyline(points),
    legs: [
      {
        steps: [
          { distance: 2500, duration: 400, name: "Mount Road", maneuver: { type: "depart", bearing_after: 90, location: [points[0].longitude, points[0].latitude] } },
          { distance: 2000, duration: 400, name: "Anna Salai", maneuver: { type: "turn", modifier: "left", location: [points[10].longitude, points[10].latitude] } },
          { distance: 700, duration: 100, name: "", maneuver: { type: "arrive", modifier: "right", location: [points.at(-1).longitude, points.at(-1).latitude] } },
        ],
      },
    ],
  };
}

async function start({ handler }) {
  const server = http.createServer(handler);
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  return { server, url: `http://127.0.0.1:${server.address().port}`, close: () => new Promise((r) => server.close(r)) };
}

const json = (res, status, body) => {
  res.writeHead(status, { "Content-Type": "application/json" });
  res.end(JSON.stringify(body));
};

module.exports = { line, osrmRoute, start, json };
