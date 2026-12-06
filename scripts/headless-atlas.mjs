import {once} from 'node:events';
import {existsSync} from 'node:fs';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {createPrivateServer} from '../server/private-runtime.mjs';

export async function startAtlasServer(config = {}) {
  const {server} = await createPrivateServer({...config, host: '127.0.0.1', port: 0, origin: null});
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  return {server, base: `http://127.0.0.1:${server.address().port}/`};
}

export async function launchAtlasBrowser() {
  const moduleName = process.env.PLAYWRIGHT_MODULE || 'playwright-core';
  const {chromium} = await import(
    path.isAbsolute(moduleName) ? pathToFileURL(moduleName).href : moduleName
  );
  const systemChromium =
    !process.env.PLAYWRIGHT_MODULE &&
    process.platform === 'linux' &&
    existsSync('/usr/bin/chromium');
  return chromium.launch({
    executablePath:
      process.env.CHROMIUM_EXECUTABLE || (systemChromium ? '/usr/bin/chromium' : undefined),
    headless: true,
    chromiumSandbox: true,
    args:
      process.env.ATLAS_SOFTWARE_GL === '1'
        ? ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader']
        : [],
  });
}
