import fs from 'node:fs'
import path from 'node:path'
import {fileURLToPath} from 'node:url'

const root = fileURLToPath(new URL('../', import.meta.url))
if (path.relative(root, process.cwd()) !== '') {
  throw Error('请在项目根目录运行，已阻止向其他目录写入。')
}

// Keep output paths relative to the Unicode working directory. Do not round-trip
// the Windows project path through a shell, a legacy code page or fs.cpSync.
export function outputPath(file) {
  const rel = path.relative(root, path.resolve(root, file))
  if (!rel || path.isAbsolute(rel) || rel === '..' || rel.startsWith('..' + path.sep)) {
    throw Error('输出路径超出项目目录：' + file)
  }
  let current = '.'
  for (const part of rel.split(path.sep)) {
    current = path.join(current, part)
    const stat = fs.lstatSync(current, {throwIfNoEntry: false})
    if (!stat) break
    if (stat.isSymbolicLink()) throw Error('输出路径包含链接或联接点：' + current)
  }
  return rel
}

export function mkdir(dir) {
  const rel = outputPath(dir)
  fs.mkdirSync(rel, {recursive: true})
  if (!fs.statSync(rel).isDirectory()) throw Error('未创建预期目录：' + rel)
}

export function copyTree(from, to, skipConfig = false) {
  if (skipConfig && path.basename(from) === 'runtime.properties') return
  const source = fs.lstatSync(from)
  if (source.isDirectory()) {
    mkdir(to)
    for (const name of fs.readdirSync(from)) {
      copyTree(path.join(from, name), path.join(to, name), skipConfig)
    }
  } else if (source.isFile()) {
    fs.copyFileSync(from, outputPath(to))
  } else {
    throw Error('拒绝复制链接或特殊文件：' + from)
  }
}

for (const dir of ['.runtime', '.runtime/data', '.runtime/tomcat', '.runtime/qa-tomcat', 'test-results']) {
  outputPath(dir)
}
