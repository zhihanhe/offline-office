import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';

export function macCommand(tab, expression) {
  const key = JSON.stringify('__woodbox_' + randomBytes(18).toString('hex'));
  return {
    tab,
    start: '(() => { const r={at:0}; window[' + key + ']=r;' +
      'setTimeout(()=>{delete window[' + key + ']},50000);' +
      'Promise.resolve(' + expression + ').then(v=>{r.text=JSON.stringify(v)}).catch(()=>{r.text=JSON.stringify({error:"page"})});' +
      'return "ok" })()',
    next: '(() => { const r=window[' + key + ']; if(!r) return ""; if(!r.text)return "wait";' +
      'let at=Math.min(r.at+262144,r.text.length); if(at<r.text.length && /[\\uD800-\\uDBFF]/.test(r.text[at-1])) at--;' +
      'const s=r.text.slice(r.at,at); r.at=at; return (at===r.text.length?"=":"+")+s })()',
    clear: 'delete window[' + key + ']',
  };
}

export function mac(browser, match, tab, expression) {
  const command = !tab ? {} : expression === null ? { tab, show: true } : macCommand(tab, expression);
  return new Promise((resolve, reject) => {
    const script = fileURLToPath(new URL('./mac.js', import.meta.url));
    const child = spawn('/usr/bin/osascript', ['-l', 'JavaScript', script], { stdio: ['pipe', 'pipe', 'ignore'] });
    const timer = setTimeout(() => child.kill(), 55000);
    child.on('error', () => reject(Error('permission')));
    child.stdin.on('error', () => {});
    child.stdin.end(JSON.stringify({ browser, match, ...command }));
    let out = '';
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', part => {
      out += part;
      if (out.length > 48 * 1024 * 1024) child.kill();
    });
    child.on('close', code => {
      clearTimeout(timer);
      if (code === null) return reject(Error('timeout'));
      try {
        if (code !== 0) throw Error();
        const data = JSON.parse(out);
        if (['permission', 'changed', 'notRunning'].includes(data.error)) return reject(Error(data.error));
        resolve(data);
      } catch { reject(Error('permission')); }
    });
  });
}
