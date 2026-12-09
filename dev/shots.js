// Takes the store screenshots from dev/preview.html: `node dev/shots.js <dir with node_modules/playwright> <repo dir>`.
const {chromium} = require(process.argv[2] + "/node_modules/playwright");
(async () => {
  const b = await chromium.launch();
  const p = await b.newPage({viewport: {width: 1280, height: 720}});
  const errs = []; p.on("pageerror", e => errs.push(String(e))); p.on("console", m => { if (m.type() === "error") errs.push(m.text()); });
  for (const [q, out] of [["preview.html", "sides"], ["preview.html?above", "above"], ["events.html", "events"]]) {
    await p.goto("file://" + process.argv[3] + "/dev/" + q);
    await p.waitForTimeout(6500);
    await p.screenshot({path: process.argv[3] + "/media/" + out + ".png"});
  }
  console.log("errors:", errs);
  await b.close();
})();
