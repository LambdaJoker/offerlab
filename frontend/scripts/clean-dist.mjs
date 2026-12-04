// Windows 上 rmSync 对递归目录无效，逐级 unlink/rmdir 才能清干净
import { existsSync, lstatSync, readdirSync, rmdirSync, unlinkSync } from "node:fs";
import { join } from "node:path";

function remove(path) {
  if (!existsSync(path)) return;
  const st = lstatSync(path);
  if (st.isDirectory()) {
    for (const name of readdirSync(path)) remove(join(path, name));
    rmdirSync(path);
  } else {
    unlinkSync(path);
  }
}

remove("dist");
console.log(`dist cleaned: ${!existsSync("dist")}`);
