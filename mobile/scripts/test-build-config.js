const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const appConfigPath = path.join(__dirname, '..', 'app.config.js');
const easConfigPath = path.join(__dirname, '..', 'eas.json');
const loadConfig = `require(${JSON.stringify(appConfigPath)})`;
const easConfig = JSON.parse(fs.readFileSync(easConfigPath, 'utf8'));

for (const profile of ['development', 'preview', 'production']) {
    assert.strictEqual(
        easConfig.build[profile].environment,
        profile,
        `${profile} build must select its matching Expo environment`
    );
    assert(
        !easConfig.build[profile].env?.EXPO_PUBLIC_API_URL,
        `${profile} build must not embed an API URL in eas.json`
    );
}

function runConfig(profile, apiUrl) {
    const env = {
        ...process.env,
        EAS_BUILD: 'true',
        EAS_BUILD_PROFILE: profile
    };
    if (apiUrl === undefined) {
        delete env.EXPO_PUBLIC_API_URL;
    } else {
        env.EXPO_PUBLIC_API_URL = apiUrl;
    }

    return spawnSync(process.execPath, ['-e', loadConfig], {
        cwd: path.dirname(appConfigPath),
        env,
        encoding: 'utf8'
    });
}

function assertRejected(profile, apiUrl, message) {
    const result = runConfig(profile, apiUrl);
    assert.notStrictEqual(result.status, 0, `${profile} should reject ${apiUrl || 'a missing API URL'}`);
    assert(
        `${result.stderr}${result.stdout}`.includes(message),
        `Expected ${profile} config error to include "${message}"`
    );
}

assertRejected('production', undefined, 'Set EXPO_PUBLIC_API_URL');
assertRejected('preview', 'http://api.example.edu/api', 'requires an HTTPS API URL');
assertRejected(
    'production',
    'https://attendance.trycloudflare.com/api',
    'requires a stable public API hostname'
);
assertRejected(
    'production',
    'https://192.168.1.25/api',
    'requires a stable public API hostname'
);
assert.strictEqual(
    runConfig('production', 'https://api.example.edu/api').status,
    0,
    'production accepts a stable HTTPS API hostname'
);
assert.strictEqual(
    runConfig('development', 'http://192.168.1.25:5000/api').status,
    0,
    'development accepts a local HTTP API address'
);

console.log('Build API URL configuration tests passed.');
