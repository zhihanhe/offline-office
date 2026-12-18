import { spawn } from 'node:child_process';
import { serve } from './server.mjs';

if (Number(process.versions.node.split('.')[0]) < 22) {
  console.error('请先安装 Node.js 22 或更新的 LTS 版本。 https://nodejs.org/');
  process.exit(1);
}
try {
  const app = await serve();
  console.log('\n小木箱 · 本地版\n\n如果没有自动打开，请在本机浏览器访问\n' + app.url +
    '\n\n这是本次启动专用的本机链接，请勿分享。\n资料保存在用户主目录的 .xiaomuxiang/workspace.json。\n保持本窗口打开。退出前请等待保存完成，按 Ctrl+C 停止。\n');
  const [bin, ...args] = process.platform === 'darwin' ? ['/usr/bin/open'] :
    process.platform === 'win32' ? ['rundll32.exe', 'url.dll,FileProtocolHandler'] : ['xdg-open'];
  const opener = spawn(bin, [...args, app.url], { stdio: 'ignore' });
  opener.on('error', () => console.log('请手动打开上面的本机链接。'));
  let stopping = false;
  const quit = async () => {
    if (stopping) return;
    stopping = true;
    await app.stop();
    process.exit(0);
  };
  for (const signal of ['SIGINT','SIGTERM','SIGHUP']) process.on(signal, quit);
} catch (e) {
  console.error(e.code === 'EADDRINUSE' ? '小木箱已在运行或端口 47831 被占用。请查看先前的启动窗口。' :
    '无法启动小木箱。请检查程序是否解压完整，用户主目录是否可写，原资料库是否完好。');
  process.exitCode = 1;
}
