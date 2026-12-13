
const configuredApiUrl = process.env.EXPO_PUBLIC_API_URL?.trim();
const easBuild = process.env.EAS_BUILD === 'true';
const buildProfile = process.env.EAS_BUILD_PROFILE || 'development';

if (easBuild) {
  if (!configuredApiUrl) {
    throw new Error(
      'Set EXPO_PUBLIC_API_URL in the EAS environment selected by this build profile before building.'
    );
  }

  let apiUrl;
  try {
    apiUrl = new URL(configuredApiUrl);
  } catch {
    throw new Error('EXPO_PUBLIC_API_URL must be an absolute HTTP or HTTPS URL.');
  }

  if (!['https:', 'http:'].includes(apiUrl.protocol) || apiUrl.username || apiUrl.password) {
    throw new Error('EXPO_PUBLIC_API_URL must be an absolute HTTP or HTTPS URL without embedded credentials.');
  }

  if (buildProfile !== 'development') {
    const hostname = apiUrl.hostname.toLowerCase();
    const isIpAddress = /^\d{1,3}(\.\d{1,3}){3}$/.test(hostname) || hostname.includes(':');
    const isLocalHost = hostname === 'localhost' ||
      hostname.endsWith('.localhost') ||
      hostname.endsWith('.local') ||
      hostname === '127.0.0.1';

    if (apiUrl.protocol !== 'https:') {
      throw new Error(`The ${buildProfile} Android build requires an HTTPS API URL.`);
    }

    if (isIpAddress || isLocalHost || hostname.endsWith('.trycloudflare.com')) {
      throw new Error(
        `The ${buildProfile} Android build requires a stable public API hostname, not a local IP or temporary tunnel.`
      );
    }
  }
}

module.exports = {
  name: 'College Attendance System',
  slug: 'college-attendance-system',
  version: '1.0.0',
  orientation: 'portrait',
  icon: './assets/icon.png',
  userInterfaceStyle: 'light',

  plugins: [
    'expo-secure-store',
    'expo-document-picker',
    [
      'expo-image-picker',
      {
        cameraPermission: false,
        microphonePermission: false,
      },
    ],
    'expo-sharing',
    [
      'expo-build-properties',
      {
        android: {
          usesCleartextTraffic:
            configuredApiUrl?.startsWith('http://') || false,
        },
      },
    ],
  ],

  ios: {
    bundleIdentifier: 'edu.thrc.collegeattendance',
    supportsTablet: true,
  },

  android: {
    package: 'edu.thrc.collegeattendance',
    versionCode: 1,
    adaptiveIcon: {
      backgroundColor: '#E6F4FE',
      foregroundImage: './assets/android-icon-foreground.png',
      backgroundImage: './assets/android-icon-background.png',
      monochromeImage: './assets/android-icon-monochrome.png',
    },
    predictiveBackGestureEnabled: false,
  },

  web: {
    favicon: './assets/favicon.png',
  },

  extra: {
    eas: {
      projectId: '2cc2f27f-8345-4d93-bad9-c55b1bf4544d',
    },
  },
};

/* for loop concept is not have been used in here so no nedd for the for loop concept in this file. */

