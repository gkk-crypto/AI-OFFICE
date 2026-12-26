const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const { spawn } = require("node:child_process");

const serverSource = fs.readFileSync("server.js", "utf8");
const routingStart = serverSource.indexOf("function selectEmployee(");
const routingEnd = serverSource.indexOf("// EXECUTE AI ORDER", routingStart);
assert.ok(routingStart >= 0 && routingEnd > routingStart, "employee routing function must exist");
const routingContext = {};
vm.runInNewContext(serverSource.slice(routingStart, routingEnd) + "\nthis.selectEmployee = selectEmployee;", routingContext);
assert.equal(
  routingContext.selectEmployee("خدمة ذكاء اصطناعي", "سوي لي مشروع خطير يجيب فلوس"),
  "Sales AI",
  "income-oriented business ideas must route to Sales AI"
);
assert.equal(
  routingContext.selectEmployee("خطاب رسمي", "اكتب لي خطاب رسمي لموظف إدارة شركة"),
  "Letters AI",
  "formal letters must route to Letters AI"
);
assert.ok(serverSource.includes("لا تتوقف عند قالب فارغ"), "Letters AI must create a useful draft when details are missing");
console.log("Employee routing and formal-letter prompt tests passed.");

const html = fs.readFileSync("public/index.html", "utf8");
const scriptStart = html.indexOf("<script>");
const scriptEnd = html.lastIndexOf("</script>");
assert.ok(scriptStart >= 0 && scriptEnd > scriptStart, "dashboard must contain an inline JavaScript bundle");
new vm.Script(html.slice(scriptStart + "<script>".length, scriptEnd));
console.log("Dashboard JavaScript syntax passed.");

const port = 18347;
const base = `http://127.0.0.1:${port}`;
const child = spawn(process.execPath, ["server.js"], {
  env: { ...process.env, PORT: String(port), OPENAI_API_KEY: "", OPENAI_MODEL: "gpt-6-luna", ADMIN_USERNAME: "ci-admin", ADMIN_PASSWORD: "ci-password" },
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
    console.log("Smoke tests passed: health, admin authentication, order CRUD, delivery guard, quality guard, AI configuration guard.");
  } catch (error) {
    console.error(error);
    process.exitCode = 1;
  } finally {
    child.kill("SIGTERM");
  }
})();
