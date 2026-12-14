// Preload only in a credential-free synthetic QA server. Never used in deployment.
const fs = require("node:fs");
const assert = require("node:assert/strict");
const file = process.env.SITETALENT_QA_CLOCK_FILE;
assert.equal(process.env.SITETALENT_OPS_TEST_MODE, "memory");
assert.ok(file && !process.env.GOOGLE_APPLICATION_CREDENTIALS && !process.env.FIREBASE_SERVICE_ACCOUNT_PATH);
const realNow = Date.now.bind(Date);
Date.now = () => realNow() + Number(fs.readFileSync(file, "utf8").trim() || 0);
