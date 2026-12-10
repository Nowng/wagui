const { spawn } = require('child_process');

const child = spawn('node', ['dist/cli.js', '1p'], {
  stdio: ['pipe', 'pipe', 'pipe']
});

child.stdin.write('a\nb\nc\n');
child.stdin.end();

let stdout = '';
let stderr = '';

child.stdout.on('data', (data) => {
  stdout += data.toString();
});

child.stderr.on('data', (data) => {
  stderr += data.toString();
});

child.on('close', (code) => {
  console.log('Exit code:', code);
  console.log('Stdout:', JSON.stringify(stdout));
  console.log('Stderr:', JSON.stringify(stderr));
});
