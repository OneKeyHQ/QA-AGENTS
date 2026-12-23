// First-run onboarding writes to a wallet instance, so authorization belongs to
// one verified session on one platform and device, never to the whole process.
const grants = new WeakMap();

export function grantOnboarding(driver, { platform, udid }) {
  if (!driver?.sessionId || !udid) throw new Error('无法为未绑定设备的会话授予首次引导权限');
  grants.set(driver, Object.freeze({ platform, udid, sessionId: driver.sessionId }));
}

export function onboardingGrant(driver) {
  const grant = driver && grants.get(driver);
  return grant && grant.sessionId === driver.sessionId ? grant : undefined;
}

// Android CLI: MOBILE_ONBOARD_DISPOSABLE=1 + APPIUM_ANDROID_UDID.
// iOS needs its own MOBILE_IOS_ONBOARD_UDID; Android settings never apply to iOS.
export function requestedOnboarding(platform, { androidSession, env = process.env } = {}) {
  if (platform === 'android') {
    const udid = androidSession?.serial ?? env.APPIUM_ANDROID_UDID?.trim();
    const wanted = androidSession ? Boolean(androidSession.onboarding) : env.MOBILE_ONBOARD_DISPOSABLE === '1';
    return wanted ? { platform, udid } : undefined;
  }
  const udid = env.MOBILE_IOS_ONBOARD_UDID?.trim();
  return udid && udid === env.APPIUM_IOS_UDID?.trim() ? { platform, udid } : undefined;
}
