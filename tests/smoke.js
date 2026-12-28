const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const os = require("node:os");
const path = require("node:path");
const { spawn } = require("node:child_process");

const html = fs.readFileSync("public/index.html", "utf8");
const portalHtml = fs.readFileSync("public/portal.html", "utf8");
const serverSource = fs.readFileSync("server.js", "utf8");
assert.ok(html.includes('value="سيرة ذاتية (CV)"'), "dashboard must offer the CV service");
assert.match(html, /CV AI/, "dashboard must list the CV specialist");
assert.match(serverSource, /"CV AI"/, "server must route CV requests to the CV specialist");
assert.match(serverSource, /أنظمة ATS/, "CV specialist must include ATS guidance");
assert.match(serverSource, /customerAccessTokenHash/, "customer follow-up must store only a token hash");
assert.match(serverSource, /timingSafeEqual/, "customer follow-up tokens must use constant-time comparison");
const scriptStart = html.indexOf("<script>");
const scriptEnd = html.lastIndexOf("</script>");
assert.ok(scriptStart >= 0 && scriptEnd > scriptStart, "dashboard must contain an inline JavaScript bundle");
new vm.Script(html.slice(scriptStart + "<script>".length, scriptEnd));
const portalScriptStart = portalHtml.indexOf("<script>");
const portalScriptEnd = portalHtml.lastIndexOf("</script>");
assert.ok(portalScriptStart >= 0 && portalScriptEnd > portalScriptStart, "customer portal must contain its client script");
new vm.Script(portalHtml.slice(portalScriptStart + "<script>".length, portalScriptEnd));
assert.match(portalHtml, /id="customerRequest"/, "customer portal must expose a service request form");
assert.match(portalHtml, /fetch\("\/api\/orders"/, "customer portal must submit through the existing order API");
console.log("Dashboard and customer portal JavaScript syntax passed.");

const port = 18347;
const base = `http://127.0.0.1:${port}`;
const testDataDir = fs.mkdtempSync(path.join(os.tmpdir(), "ai-office-smoke-"));
const child = spawn(process.execPath, ["server.js"], {
  env: { ...process.env, PORT: String(port), DATA_DIR: testDataDir, OPENAI_API_KEY: "", OPENAI_MODEL: "gpt-6-luna", ADMIN_USERNAME: "ci-admin", ADMIN_PASSWORD: "ci-password", ENABLE_DEMO_WORKFLOW: "true" },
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

    const crossOriginAdmin = await fetch(base + "/api/orders/unknown/messages", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: "Basic " + Buffer.from("ci-admin:ci-password").toString("base64"),
        Origin: "https://untrusted.example"
      },
      body: JSON.stringify({ message: "محاولة من مصدر خارجي" })
    });
    assert.equal(crossOriginAdmin.status, 403, "cross-origin state-changing requests must be blocked");

    const portal = await fetch(base + "/portal");
    assert.equal(portal.status, 200, "customer portal route must be available");
    assert.match(await portal.text(), /مساحة إنجازك الرقمية/, "portal route must serve the customer-facing page");

    const healthResponse = await fetch(base + "/api/health");
    const health = { status: healthResponse.status, body: await healthResponse.json() };
    assert.equal(health.status, 200);
    assert.equal(health.body.status, "online");
    assert.equal("model" in health.body, false, "health endpoint must not disclose model configuration");
    assert.equal(healthResponse.headers.get("x-content-type-options"), "nosniff");
    assert.equal(healthResponse.headers.get("x-frame-options"), "DENY");
    assert.ok(healthResponse.headers.get("content-security-policy"));
    assert.equal(healthResponse.headers.get("access-control-allow-origin"), null, "cross-origin access must not be enabled by default");
    assert.match(healthResponse.headers.get("cache-control") || "", /no-store/, "API responses must not be cached");

    const oversized = await fetch(base + "/api/orders", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ customerName: "X".repeat(1_100_000) })
    });
    assert.equal(oversized.status, 413, "oversized JSON payloads must be rejected");

    // Full zero-charge demo: order -> simulated checkout -> mock work -> human approval -> customer confirmation.
    const demoCreated = await fetch(base + "/api/demo/orders", {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({})
    });
    const demoCreateBody = await demoCreated.json();
    assert.equal(demoCreated.status, 201);
    assert.equal(demoCreateBody.demo, true);
    assert.equal(demoCreateBody.order.price, 0);
    const demoId = demoCreateBody.order.id;
    const demoToken = demoCreateBody.accessToken;

    const demoCheckout = await fetch(base + "/api/demo/orders/" + demoId + "/checkout", {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-order-access-token": demoToken },
      body: JSON.stringify({})
    });
    const demoCheckoutBody = await demoCheckout.json();
    assert.equal(demoCheckout.status, 200);
    assert.equal(demoCheckoutBody.paymentMode, "simulation");
    assert.equal(demoCheckoutBody.demoPaymentStatus, "test_paid");
    assert.equal(demoCheckoutBody.paymentStatus, "unpaid");
    assert.equal(demoCheckoutBody.amount, 0);
    assert.equal(demoCheckoutBody.charged, false);

    const demoExecution = await json("/api/orders/" + demoId + "/demo-execute", { method: "POST", body: JSON.stringify({}) });
    assert.equal(demoExecution.status, 200);
    assert.equal(demoExecution.body.order.status, "review");
    assert.equal(demoExecution.body.order.executionMode, "simulation");
    assert.equal(demoExecution.body.order.qualityReview.passed, true);

    const demoDelivery = await json("/api/orders/" + demoId + "/status", {
      method: "PATCH", body: JSON.stringify({ status: "delivered", humanApproval: true })
    });
    assert.equal(demoDelivery.status, 200);
    assert.equal(demoDelivery.body.order.status, "delivered");

    const demoCustomerView = await fetch(base + "/api/portal/orders/" + demoId, {
      headers: { "x-order-access-token": demoToken }, cache: "no-store"
    });
    const demoCustomerBody = await demoCustomerView.json();
    assert.equal(demoCustomerView.status, 200);
    assert.equal(demoCustomerBody.order.status, "delivered");
    assert.equal(demoCustomerBody.order.isDemo, true);
    assert.equal(demoCustomerBody.order.demoPaymentStatus, "test_paid");
    assert.match(demoCustomerBody.order.aiResult, /محاكاة تجريبية/);

    const cvOrder = await json("/api/orders", {
      method: "POST",
      body: JSON.stringify({ customerName: "CV Routing Test", customerEmail: "cv-routing@example.com", service: "سيرة ذاتية (CV)", description: "إنشاء سيرة ذاتية احترافية" })
    });
    assert.equal(cvOrder.status, 201);
    const cvDetails = await json("/api/orders/" + cvOrder.body.order.id);
    assert.equal(cvDetails.body.order.assignedEmployee, "CV AI", "CV requests must route to CV AI");

    for (const cvService of ["السيرة الذاتية", "سيره ذاتيه", "Resume", "Curriculum Vitae"]) {
      const aliasOrder = await json("/api/orders", {
        method: "POST",
        body: JSON.stringify({ customerName: "CV Alias Test", customerEmail: "cv-alias@example.com", service: cvService, description: "طلب اختبار توجيه" })
      });
      assert.equal(aliasOrder.status, 201);
      const aliasDetails = await json("/api/orders/" + aliasOrder.body.order.id);
      assert.equal(aliasDetails.body.order.assignedEmployee, "CV AI", "CV service aliases must route to CV AI: " + cvService);
    }

    const letterOrder = await json("/api/orders", {
      method: "POST",
      body: JSON.stringify({ customerName: "Letter Routing Test", customerEmail: "letter-routing@example.com", service: "خطاب رسمي", description: "يتضمن المستند كلمة CV" })
    });
    assert.equal(letterOrder.status, 201);
    const letterDetails = await json("/api/orders/" + letterOrder.body.order.id);
    assert.equal(letterDetails.body.order.assignedEmployee, "Letters AI", "selected letter service must take priority over unrelated CV words");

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
    assert.match(created.body.accessToken, /^[a-f0-9]{64}$/i, "new orders must return a one-time customer access token");
    const customerWithoutToken = await fetch(base + "/api/portal/orders/" + id);
    assert.equal(customerWithoutToken.status, 404, "customer order details must not reveal whether an order ID exists");
    const customerWithWrongToken = await fetch(base + "/api/portal/orders/" + id, {
      headers: { "x-order-access-token": "0".repeat(64) },
      cache: "no-store"
    });
    assert.equal(customerWithWrongToken.status, 404, "invalid tokens must not reveal order existence");
    const customerWithToken = await fetch(base + "/api/portal/orders/" + id, {
      headers: { "x-order-access-token": created.body.accessToken },
      cache: "no-store"
    });
    assert.equal(customerWithToken.status, 200, "valid customer token must allow read-only order tracking");
    assert.equal(customerWithToken.headers.get("cache-control"), "no-store");
    const customerOrderBody = await customerWithToken.json();
    assert.equal(customerOrderBody.order.assignedEmployee, "AI General Office", "new orders must be routed to a specialist immediately");
    const invalidCustomerMessage = await fetch(base + "/api/portal/orders/" + id + "/messages", {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-order-access-token": created.body.accessToken },
      body: JSON.stringify({ message: "" })
    });
    assert.equal(invalidCustomerMessage.status, 400, "customer messages must reject empty content");
    const queuedCustomerMessage = await fetch(base + "/api/portal/orders/" + id + "/messages", {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-order-access-token": created.body.accessToken },
      body: JSON.stringify({ message: "أرغب في معرفة خطوات تنفيذ طلبي" })
    });
    assert.equal(queuedCustomerMessage.status, 202, "customer messages must be saved even when AI is not configured");
    const queuedMessageBody = await queuedCustomerMessage.json();
    assert.equal(queuedMessageBody.success, true);
    assert.equal(queuedMessageBody.queued, true);
    const orderAfterMessage = await fetch(base + "/api/portal/orders/" + id, {
      headers: { "x-order-access-token": created.body.accessToken },
      cache: "no-store"
    });
    const orderAfterMessageBody = await orderAfterMessage.json();
    assert.equal(orderAfterMessageBody.order.messages.length, 1, "saved customer messages must appear in order tracking");
    assert.equal(orderAfterMessageBody.order.messages[0].content, "أرغب في معرفة خطوات تنفيذ طلبي");


    const unauthorizedReply = await fetch(base + "/api/orders/" + cvOrder.body.order.id + "/messages", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ message: "رد غير مصادق عليه" })
    });
    assert.equal(unauthorizedReply.status, 401, "admin replies must require authentication");

    const adminReply = await json("/api/orders/" + cvOrder.body.order.id + "/messages", {
      method: "POST",
      body: JSON.stringify({ message: "وصلتنا بيانات سيرتك، وسنراجعها." })
    });
    assert.equal(adminReply.status, 201);
    assert.equal(adminReply.body.conversation.at(-1).role, "admin");

    const customerReplyView = await fetch(base + "/api/portal/orders/" + cvOrder.body.order.id, {
      headers: { "x-order-access-token": cvOrder.body.accessToken }, cache: "no-store"
    });
    const customerReplyBody = await customerReplyView.json();
    assert.equal(customerReplyBody.order.messages.at(-1).role, "admin", "admin replies must be visible in customer tracking");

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

    const deleted = await json(`/api/orders/${id}`, { method: "DELETE" });
    assert.equal(deleted.status, 200);
    console.log("Smoke tests passed: security, zero-charge demo checkout, simulated execution, human-approved delivery, customer delivery confirmation, and existing order protections.");
  } catch (error) {
    console.error(error);
    process.exitCode = 1;
  } finally {
    if (child.exitCode === null) {
      await new Promise(resolve => {
        child.once("exit", resolve);
        child.kill("SIGTERM");
      });
    }
    fs.rmSync(testDataDir, { recursive: true, force: true });
  }
})();
