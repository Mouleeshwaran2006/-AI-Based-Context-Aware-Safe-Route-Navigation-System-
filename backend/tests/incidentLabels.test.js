const test = require("node:test");
const assert = require("node:assert/strict");
const { start, json } = require("./helpers/mockServers");

test("incident records are labelled by what the data really is", async (t) => {
  let provenance = { basis: "sample", name: "Illustrative seed data", verified: false };
  const ai = await start({
    handler: (req, res) =>
      json(res, 200, {
        provenance,
        records: [{ id: "r1", category: "theft", incident_type: "Theft", safety_notes: "", latitude: 13.0, longitude: 80.2, occurred_date: "2025-03-10" }],
      }),
  });
  t.after(() => ai.close());
  process.env.AI_SERVICE_URL = ai.url;
  const { getHistoricalIncidents } = require("../src/services/incident.service");

  const label = async () => (await getHistoricalIncidents({ limit: 5 })).incidents[0].verificationStatus;
  assert.equal(await label(), "sample_data");
  provenance = { basis: "media_reports", name: "Media-reported incidents", verified: false };
  assert.equal(await label(), "media_reported");
  provenance = { basis: "dataset", name: "police.csv", verified: false };
  assert.equal(await label(), "dataset");
});
