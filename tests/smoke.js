const assert = require("node:assert/strict");
const { spawn } = require("node:child_process");

const port = 18347;
const base = `http://127.0.0.1:${port}`;
const child = spawn(process.execPath, ["server.js"], {
  env: { ...process.env, PORT: String(port), OPENAI_API_KEY: "", OPENAI_MODEL: "gpt-6-luna", ADMIN_PASSWORD: "ci-admin-password", ADMIN_SESSION_SECRET: "ci-session-secret-at-least-32-characters-long" },
  stdio: ["ignore", "pipe", "pipe"]
});
let logs = "";
let adminCookie = "";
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
    headers: { "Content-Type": "application/json", ...(adminCookie ? { Cookie: adminCookie } : {}), ...(options.headers || {}) }
  });
  return { status: response.status, body: await response.json() };
}

(async () => {
  try {
    await waitForServer();
    const health = await json("/api/health");
    assert.equal(health.body.status, "online");

    const deniedDashboard = await json("/api/dashboard");
    assert.equal(deniedDashboard.status, 401, "admin APIs must reject anonymous requests");

    const loginResponse = await fetch(base + "/api/admin/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ password: "ci-admin-password" })
    });
    const loginBody = await loginResponse.json();
    assert.equal(loginResponse.status, 200);
    assert.equal(loginBody.success, true);
    adminCookie = String(loginResponse.headers.get("set-cookie") || "").split(";")[0];
    assert.ok(adminCookie.startsWith("ai_office_admin="));

    const anonymousCvExport = await fetch(base + "/api/orders/unknown/cv.docx");
    assert.equal(anonymousCvExport.status, 401, "CV exports must require admin authentication");

    const allowedDashboard = await json("/api/dashboard");
    assert.equal(allowedDashboard.status, 200);
    const baselineRevenue = Number(allowedDashboard.body.revenue || 0);
    const baselinePaidOrders = Number(allowedDashboard.body.paidOrders || 0);

    const catalog = await json("/api/public/services");
    assert.equal(catalog.status, 200);
    assert.ok(catalog.body.services.some(item => item.id === "resume"));

    const publicOrder = await json("/api/public/orders", {
      method: "POST",
      body: JSON.stringify({
        customerName: "Public Customer",
        customerEmail: "customer@example.com",
        serviceId: "resume",
        cvTemplate: "modern",
        cvLanguage: "bilingual",
        description: "صاحب السيرة: أحمد محمد العتيبي. إنشاء سيرة ذاتية احترافية.",
        price: 1
      })
    });
    assert.equal(publicOrder.status, 201);
    assert.equal(publicOrder.body.order.price, 59, "public order price must come from server catalog");
    assert.equal(publicOrder.body.order.paymentStatus, "unpaid");
    const afterUnpaidPublicOrder = await json("/api/dashboard");
    assert.equal(afterUnpaidPublicOrder.body.revenue, baselineRevenue, "an unpaid storefront order must not increase revenue");
    assert.equal(afterUnpaidPublicOrder.body.paidOrders, baselinePaidOrders, "an unpaid storefront order must not increase paid-order count");
    const storedPublicOrder = await json(`/api/orders/${publicOrder.body.order.id}`);
    assert.equal(storedPublicOrder.body.order.cvTemplate, "modern", "selected CV template must be saved on the order");
    assert.equal(storedPublicOrder.body.order.cvLanguage, "bilingual", "selected CV language must be saved on the order");
    assert.equal(publicOrder.body.order.status, "new");

    const removePublicOrder = await json(`/api/orders/${publicOrder.body.order.id}`, {
      method: "DELETE"
    });
    assert.equal(removePublicOrder.status, 200);

    const created = await json("/api/orders", {
      method: "POST",
      body: JSON.stringify({
        customerName: "CI Test",
        customerEmail: "ci@example.com",
        service: "اختبار",
        price: 25,
        description: "طلب اختبار آلي"
      })
    });
    assert.equal(created.status, 201);
    const id = created.body.order.id;
    const afterUnpaidInternalOrder = await json("/api/dashboard");
    assert.equal(afterUnpaidInternalOrder.body.revenue, baselineRevenue, "an unpaid internal order must not increase revenue");
    assert.equal(afterUnpaidInternalOrder.body.paidOrders, baselinePaidOrders, "an unpaid internal order must not increase paid-order count");
    const emptyCvExport = await json(`/api/orders/${id}/cv.docx`);
    assert.equal(emptyCvExport.status, 409, "CV export must reject orders without a generated CV result");

    const cvOrder = await json("/api/orders", {
      method: "POST",
      body: JSON.stringify({
        customerName: "CV Template Test",
        customerEmail: "cv-template@example.com",
        service: "سيرة ذاتية",
        price: 59,
        description: "طلب اختبار قوالب السيرة الذاتية"
      })
    });
    assert.equal(cvOrder.status, 201);
    const cvId = cvOrder.body.order.id;
    const saveCvResult = await json(`/api/orders/${cvId}`, {
      method: "PUT",
      body: JSON.stringify({ aiResult: "[[ARABIC VERSION]]\n# الملخص المهني\nمحمد مثال\n## المهارات\n- التواصل والعمل الجماعي\n[[ENGLISH VERSION]]\n# Professional Summary\nSample Candidate\n## Skills\n- Communication and teamwork" })
    });
    assert.equal(saveCvResult.status, 200);
    for (const template of ["classic", "modern", "executive", "minimal"]) {
      const printResponse = await fetch(`${base}/api/orders/${cvId}/cv/print?template=${template}`, { headers: { Cookie: adminCookie } });
      assert.equal(printResponse.status, 200);
      const printHtml = await printResponse.text();
      assert.ok(printHtml.includes(`class="cv cv-${template}"`), `print export must apply ${template} design`);
      const expectedFont = ({ classic: "Arial", modern: "Cairo", executive: "Arial", minimal: "Tajawal" })[template];
      assert.ok(printHtml.includes(`font-family:"${expectedFont}"`), `print export must apply ${expectedFont} font for ${template}`);
      assert.ok(printHtml.includes('class="rtl" lang="ar" dir="rtl"'), "print export must preserve Arabic RTL paragraphs");
      assert.ok(printHtml.includes('class="ltr" lang="en" dir="ltr"'), "print export must preserve English LTR paragraphs");
      const wordResponse = await fetch(`${base}/api/orders/${cvId}/cv.docx?template=${template}`, { headers: { Cookie: adminCookie } });
      assert.equal(wordResponse.status, 200);
      assert.match(wordResponse.headers.get("content-type") || "", /wordprocessingml\.document/);
      const wordBytes = Buffer.from(await wordResponse.arrayBuffer());
      assert.equal(wordBytes.subarray(0, 2).toString(), "PK", "Word export must be a valid ZIP-based DOCX container");
    }
    const removeCvOrder = await json(`/api/orders/${cvId}`, { method: "DELETE" });
    assert.equal(removeCvOrder.status, 200);

    const executeBeforePayment = await json(`/api/orders/${id}/execute`, {
      method: "POST",
      body: JSON.stringify({})
    });
    assert.equal(executeBeforePayment.status, 409, "AI execution must require confirmed payment");

    const confirmPayment = await json(`/api/orders/${id}/payment`, {
      method: "PATCH",
      body: JSON.stringify({ paymentStatus: "paid" })
    });
    assert.equal(confirmPayment.status, 200);
    const paidDashboard = await json("/api/dashboard");
    assert.equal(paidDashboard.body.revenue, baselineRevenue + 25, "revenue must increase only by the newly paid order");
    assert.equal(paidDashboard.body.paidOrders, baselinePaidOrders + 1, "paid-order count must increase only after payment confirmation");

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
    const logout = await json("/api/admin/logout", { method: "POST" });
    assert.equal(logout.status, 200);
    adminCookie = "";
    const deniedAfterLogout = await json("/api/orders");
    assert.equal(deniedAfterLogout.status, 401, "logout must revoke admin access");

    console.log("Smoke tests passed: storefront, server pricing, admin authentication, order CRUD, delivery guard, quality guard, AI configuration guard.");
  } catch (error) {
    console.error(error);
    process.exitCode = 1;
  } finally {
    child.kill("SIGTERM");
  }
})();
