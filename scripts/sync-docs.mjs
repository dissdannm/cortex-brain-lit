// 把构建产物同步到 docs/（GitHub Pages 的发布目录）
import { cpSync, rmSync, existsSync, writeFileSync } from 'node:fs';

if (!existsSync('dist')) {
  console.error('未找到 dist/，请先执行 npm run build');
  process.exit(1);
}
rmSync('docs', { recursive: true, force: true });
cpSync('dist', 'docs', { recursive: true });
writeFileSync('docs/.nojekyll', '');
console.log('已同步 dist → docs');
