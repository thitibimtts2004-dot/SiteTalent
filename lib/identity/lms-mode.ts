/** One provider per deployment. Unknown settings fail closed, never fall back. */
export const localIdentityEnabled = () =>
  !process.env.SITETALENT_IDENTITY_MODE || process.env.SITETALENT_IDENTITY_MODE === "local";
export const lmsMode = () => process.env.SITETALENT_IDENTITY_MODE === "lms";
export const LMS_WEB = "https://labor-management-system-33b06.web.app";
export const lmsProjectCatalogEnabled = () => lmsMode() && process.env.SITETALENT_LMS_PROJECT_CATALOG_ENABLED === "true";
