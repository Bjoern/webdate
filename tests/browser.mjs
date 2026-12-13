import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtemp } from "node:fs/promises";
import { createServer } from "node:http";
import { join } from "node:path";
import { env, platform } from "node:process";
const chrome = env.CHROME_BIN || ({
  win32: join(
    env.ProgramFiles || "C:/Program Files",
    "Google/Chrome/Application/chrome.exe",
  ),
  darwin: "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  linux: "google-chrome",
})[platform];

export async function runPage(html, temp, probe, argument) {
  const page = html.replace("</body>", () =>
    `<script>(${probe})(${JSON.stringify(argument)})
    .then(result => fetch("/result", {method:"POST",body:JSON.stringify(result)}))
    </script></body>`);
  const { promise, resolve, reject } = Promise.withResolvers();
  const server = createServer(async (req, res) => {
    if (req.method === "GET" && req.url === "/") {
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" }).end(
        page,
      );
    } else if (req.method === "POST" && req.url === "/result") {
      try {
        let body = "";
        for await (const chunk of req) body += chunk;
        const result = JSON.parse(body);
        res.end();
        resolve(result);
      } catch (error) {
        reject(error);
      }
    } else res.writeHead(404).end();
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const profile = await mkdtemp(join(temp, "profile-"));
  const child = spawn(chrome, [
    "--headless",
    "--no-first-run",
    "--disable-gpu",
    "--user-data-dir=" + profile,
    "http://127.0.0.1:" + server.address().port,
  ], { stdio: "ignore" });
  const closed = new Promise((done) => child.once("close", done));
  child.once("error", reject);
  child.once(
    "exit",
    (code) => reject(new Error("Chrome exited before reporting a result: " + code)),
  );
  const timeout = setTimeout(
    () => reject(new Error("Chrome did not report a result")),
    30000,
  );
  try {
    return await promise;
  } finally {
    clearTimeout(timeout);
    server.close();
    server.closeAllConnections();
    child.kill();
    await closed;
  }
}
