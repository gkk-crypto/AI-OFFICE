const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const { spawn } = require("node:child_process");
const os = require("node:os");
const path = require("node:path");

const html = fs.readFileSync("public/index.html", "utf8");
const serverSource = fs.readFileSync("server.js", "utf8");
assert.ok(html.includes('value="سيرة ذاتية (CV)"'), "dashboard must offer the CV service");
assert.match(html, /CV AI/, "dashboard must list the CV specialist");
assert.match(serverSource, /"CV AI"/, "server must route CV requests to the CV specialist");
assert.match(serverSource, /أنظمة ATS/, "CV specialist must include ATS guidance");
const scriptStart = html.indexOf("<script>");
const scriptEnd = html.lastIndexOf("</script>");
assert.ok(scriptStart >= 0 && scriptEnd > scriptStart, "dashboard must contain an inline JavaScript bundle");
new vm.Script(html.slice(scriptStart + "<script>".length, scriptEnd));
console.log("Dashboard JavaScript syntax passed.");

const testDataDir = fs.mkdtempSync(path.join(os.tmpdir(), "ai-office-smoke-"));
const port = 18347;
const base = `http://127.0.0.1:${port}`;
const child = spawn(process.execPath, ["server.js"], {
  env: { ...process.env, PORT: String(port), DATA_DIR: testDataDir, OPENAI_API_KEY: "", OPENAI_MODEL: "gpt-6-luna", ADMIN_USERNAME: "ci-admin", ADMIN_PASSWORD: "ci-password" },
  stdio: ["ignore", "pipe", "pipe"]
});
let logs = "";
child.stdout.on("data", chunk => { logs += chunk.toString(); });
child.stderr.on("data", chunk => { logs += chunk.toString(); });

async function waitForServer() {
  for (let i = 0; i < 40; i++) {
    if (child.exitCode !== null) throw new Error("Server exited early: " + logs);
    try {
      const response = await fetch(base + "/api/health");
      if (response.ok) return;
    } catch {}
    await new Promise(resolve => setTimeout(resolve, 250));
  }
  throw new Error("Server did not become healthy: " + logs);
}

async function json(path, options = {}) {
  const response = await fetch(base + path, {
    ...options,
    headers: { "Content-Type": "application/json", Authorization: "Basic " + Buffer.from("ci-admin:ci-password").toString("base64"), ...(options.headers || {}) }
  });
  return { status: response.status, body: await response.json() };
}

(async () => {
  try {
    await waitForServer();
    const unauthorized = await fetch(base + "/api/dashboard");
    assert.equal(unauthorized.status, 401, "admin APIs must reject unauthenticated requests");

    const health = await json("/api/health");
    assert.equal(health.body.status, "online");

    const created = await json("/api/orders", {
      method: "POST",
      body: JSON.stringify({
        customerName: "CI Test",
        customerEmail: "ci@example.com",
        service: "اختبار",
        description: "طلب اختبار آلي"
      })
    });
    assert.equal(created.status, 201);
    const id = created.body.order.id;

    const unpaidDashboard = await json("/api/dashboard");
    assert.equal(unpaidDashboard.body.revenue, 0, "unpaid order prices must not count as collected revenue");
    assert.equal(unpaidDashboard.body.paidOrders, 0);

    const cvCreated = await json("/api/orders", {
      method: "POST",
      body: JSON.stringify({
        customerName: "CV Test",
        customerEmail: "cv-test@example.com",
        service: "سيرة ذاتية (CV)",
        price: 25,
        description: "سيرة ذاتية تجريبية ببيانات افتراضية للاختبار فقط"
      })
    });
    assert.equal(cvCreated.status, 201);
    const cvId = cvCreated.body.order.id;
    const cvUpdated = await json(`/api/orders/${cvId}`, {
      method: "PUT",
      body: JSON.stringify({
        aiResult: "# أحمد نموذج\\n## نبذة مهنية\\nموظف إداري تجريبي\\n## التعليم\\nجامعة افتراضية"
      })
    });
    assert.equal(cvUpdated.status, 200);

    const docxResponse = await fetch(base + `/api/orders/${cvId}/cv.docx`, {
      headers: { Authorization: "Basic " + Buffer.from("ci-admin:ci-password").toString("base64") }
    });
    assert.equal(docxResponse.status, 200, "CV export must return a Word document");
    assert.match(docxResponse.headers.get("content-type") || "", /wordprocessingml/);
    const docxBytes = Buffer.from(await docxResponse.arrayBuffer());
    assert.equal(docxBytes.subarray(0, 2).toString(), "PK", "DOCX must be a valid ZIP-based Office file");

    const printResponse = await fetch(base + `/api/orders/${cvId}/cv/print`, {
      headers: { Authorization: "Basic " + Buffer.from("ci-admin:ci-password").toString("base64") }
    });
    assert.equal(printResponse.status, 200, "CV print view must be available");
    const printHtml = await printResponse.text();
    assert.match(printHtml, /نسخة تجريبية/, "synthetic CV print view must show a clear warning");
    assert.match(printHtml, /جامعة افتراضية/);

    const paid = await json(`/api/orders/${cvId}/payment`, {
      method: "PATCH",
      body: JSON.stringify({ paymentStatus: "paid" })
    });
    assert.equal(paid.status, 200);
    const paidDashboard = await json("/api/dashboard");
    assert.equal(paidDashboard.body.revenue, 25, "only paid order prices must count as revenue");
    assert.equal(paidDashboard.body.paidOrders, 1);

    const refunded = await json(`/api/orders/${cvId}/payment`, {
      method: "PATCH",
      body: JSON.stringify({ paymentStatus: "refunded" })
    });
    assert.equal(refunded.status, 200);
    const refundedDashboard = await json("/api/dashboard");
    assert.equal(refundedDashboard.body.revenue, 0, "refunded orders must not count as collected revenue");
    assert.equal(refundedDashboard.body.paidOrders, 0);

    const bypass = await json(`/api/orders/${id}/status`, {
      method: "PATCH",
      body: JSON.stringify({ status: "delivered", humanApproval: true })
    });
    assert.equal(bypass.status, 409, "delivery must require a passed AI quality review");

    const putBypass = await json(`/api/orders/${id}`, {
      method: "PUT",
      body: JSON.stringify({ status: "completed" })
    });
    assert.equal(putBypass.status, 403, "general update must not bypass human approval");

    const manualQuality = await json(`/api/orders/${id}/quality`, {
      method: "PATCH",
      body: JSON.stringify({ quality: 100 })
    });
    assert.equal(manualQuality.status, 403, "quality must not be manually forged");

    const aiExecute = await json(`/api/orders/${id}/execute`, {
      method: "POST",
      body: JSON.stringify({})
    });
    assert.equal(aiExecute.status, 503, "AI execution must fail clearly when API key is absent");

    const deletedCv = await json(`/api/orders/${cvId}`, { method: "DELETE" });
    assert.equal(deletedCv.status, 200);
    const deleted = await json(`/api/orders/${id}`, { method: "DELETE" });
    assert.equal(deleted.status, 200);
    console.log("Smoke tests passed: health, admin authentication, paid-only revenue, CV DOCX export, PDF print view, order CRUD, delivery guard, quality guard, AI configuration guard.");
  } catch (error) {
    console.error(error);
    process.exitCode = 1;
  } finally {
    child.kill("SIGTERM");
    fs.rmSync(testDataDir, { recursive: true, force: true });
  }
})();
