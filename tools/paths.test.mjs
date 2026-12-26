import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import {tmpdir} from 'node:os'
import {spawnSync} from 'node:child_process'
import {copyTree, mkdir, outputPath} from './project-paths.mjs'

test('中文、空格及重复复制，测试站保留独立配置', t => {
  mkdir('.runtime')
  const base = fs.mkdtempSync(path.join('.runtime', '部署 回归-'))
  t.after(() => {
    const dir = path.resolve(outputPath(base))
    assert.equal(path.dirname(dir), path.resolve('.runtime'))
    assert.ok(path.basename(dir).startsWith('部署 回归-'))
    fs.rmSync(dir, {recursive:true})
  })
  const source = path.join(base, '源文件')
  const dest = path.resolve(base, '新闻 站', 'WEB-INF', 'classes')
  const file = '商品 图片.bin'
  mkdir(source)
  fs.writeFileSync(path.join(source, file), Buffer.from([0,128,255]))
  fs.writeFileSync(path.join(source, 'runtime.properties'), 'demo')
  copyTree(source, dest, true)
  assert.deepEqual(fs.readFileSync(path.join(dest,file)), Buffer.from([0,128,255]))
  assert.equal(fs.existsSync(path.join(dest,'runtime.properties')), false)
  fs.writeFileSync(path.join(dest,'runtime.properties'), 'qa')
  fs.writeFileSync(path.join(source,file), '第二次构建')
  copyTree(source, dest, true)
  assert.equal(fs.readFileSync(path.join(dest,file),'utf8'), '第二次构建')
  assert.equal(fs.readFileSync(path.join(dest,'runtime.properties'),'utf8'), 'qa')
  const link = path.join(base, '联接')
  fs.symlinkSync(path.resolve(source), link, process.platform==='win32'?'junction':'dir')
  assert.throws(() => copyTree(source, link), /联接点/)
  assert.throws(() => copyTree(link, dest), /拒绝复制/)
})

test('拒绝写出项目、错误工作目录和同名前缀的相邻目录', () => {
  for (const p of ['..', path.resolve('..','旁边的项目'), process.cwd()+'-copy', '.']) {
    assert.throws(() => outputPath(p), /超出项目目录/)
  }
  const cmd = spawnSync(process.execPath,[path.resolve('tools/build.mjs'),'java'], {
    cwd:tmpdir(),encoding:'utf8',windowsHide:true
  })
  assert.notEqual(cmd.status,0)
  assert.match(cmd.stderr,/项目根目录/)
})
