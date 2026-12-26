const assert = require("node:assert/strict");
const { spawn } = require("node:child_process");

const port = 18347;
const base = `http://127.0.0.1:${port}`;
const child = spawn(process.execPath, ["server.js"], {
  env: { ...process.env, PORT: String(port), OPENAI_API_KEY: "", OPENAI_MODEL: "gpt-6-luna" },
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
    headers: { "Content-Type": "application/json", ...(options.headers || {}) }
  });
  return { status: response.status, body: await response.json() };
}

(async () => {
  try {
    await waitForServer();
    const health = await json("/api/health");
    assert.equal(health.body.status, "online");

    const catalog = await json("/api/public/services");
    assert.equal(catalog.status, 200);
    assert.ok(catalog.body.services.some(item => item.id === "resume"));

    const publicOrder = await json("/api/public/orders", {
      method: "POST",
      body: JSON.stringify({
        customerName: "Public Customer",
        customerEmail: "customer@example.com",
        serviceId: "resume",
        description: "إنشاء سيرة ذاتية احترافية",
        price: 1
      })
    });
    assert.equal(publicOrder.status, 201);
    assert.equal(publicOrder.body.order.price, 59, "public order price must come from server catalog");
    assert.equal(publicOrder.body.order.paymentStatus, "unpaid");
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
        description: "طلب اختبار آلي"
      })
    });
    assert.equal(created.status, 201);
    const id = created.body.order.id;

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
    console.log("Smoke tests passed: health, order CRUD, delivery guard, quality guard, AI configuration guard.");
  } catch (error) {
    console.error(error);
    process.exitCode = 1;
  } finally {
    child.kill("SIGTERM");
  }
})();
