/**
 * Web addresses the app sends people to, in one place. Change them here and
 * nowhere else.
 *
 * Built into the app for now. To change one without a new build, move it to
 * remote config: add the field to AppConfig (services/appConfig.service.ts,
 * the config/app document the version gate already reads), read it there,
 * and keep the value below as the fallback for when the read fails.
 */

/**
 * The ilmTrack website (the ilmTrack-admin console). Teachers go there to
 * import a whole class from the template (the Add Student sheet's
 * "Adding many students at once?").
 */
export const WEBSITE_URL = 'https://ilmtrack.netlify.app';

/** An address as people type it: 'ilmtrack.netlify.app', without https:// or a trailing /. */
export function displayAddress(url: string): string {
  return url.replace(/^https?:\/\//, '').replace(/\/$/, '');
}
