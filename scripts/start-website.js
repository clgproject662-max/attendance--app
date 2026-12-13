const http = require('http');
const fs = require('fs');
const path = require('path');
const { exec } = require('child_process');

const projectRoot = path.resolve(__dirname, '..');
const websiteRoot = path.resolve(projectRoot, '..', 'attendance-WEB', 'front End');
const port = Number(process.env.WEBSITE_PORT || 5500);

function checkExistingWebsite() {
  return new Promise((resolve) => {
    const request = http.get({
      hostname: '127.0.0.1',
      port,
      path: '/studentsdata.html',
      timeout: 1500,
    }, (response) => {
      let body = '';
      response.setEncoding('utf8');
      response.on('data', (chunk) => {
        body += chunk;
        if (body.length > 200000) request.destroy();
      });
      response.on('end', () => {
        resolve(
          response.statusCode === 200 &&
          body.includes('<title>Students Data</title>') &&
          body.includes('src="studentsdata.js"')
        );
      });
    });

    request.on('timeout', () => request.destroy());
    request.on('error', () => resolve(false));
  });
}

const contentTypes = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
};

const server = http.createServer((req, res) => {
  let requestPath;
  try {
    requestPath = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
  } catch {
    res.writeHead(400);
    res.end('Bad request');
    return;
  }

  const relativePath = requestPath === '/' ? 'index.html' : requestPath.replace(/^\/+/, '');
  const filePath = path.resolve(websiteRoot, relativePath);
  if (filePath !== websiteRoot && !filePath.startsWith(`${websiteRoot}${path.sep}`)) {
    res.writeHead(403);
    res.end('Forbidden');
    return;
  }

  fs.stat(filePath, (statError, stats) => {
    if (!statError && stats.isDirectory()) {
      return serveFile(path.join(filePath, 'index.html'), res);
    }
    if (statError) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Not found');
      return;
    }
    serveFile(filePath, res);
  });
});

function serveFile(filePath, res) {
  fs.readFile(filePath, (error, content) => {
    if (error) {
      res.writeHead(error.code === 'ENOENT' ? 404 : 500);
      res.end(error.code === 'ENOENT' ? 'Not found' : 'Server error');
      return;
    }

    res.writeHead(200, {
      'Content-Type': contentTypes[path.extname(filePath).toLowerCase()] || 'application/octet-stream',
      'Cache-Control': 'no-store',
    });
    res.end(content);
  });
}

server.on('error', async (error) => {
  if (error.code === 'EADDRINUSE' && await checkExistingWebsite()) {
    console.log(`[website] Attendance website is already running on port ${port}; reusing it.`);
    return;
  }
  console.error(`[website] Could not start on port ${port}: ${error.message}`);
  process.exitCode = 1;
});

server.listen(port, '0.0.0.0', () => {
  const url = `http://localhost:${port}`;
  console.log(`[website] Attendance website running at ${url}`);
  if (process.platform === 'win32') {
    exec(`start "" "${url}"`);
  }
});
