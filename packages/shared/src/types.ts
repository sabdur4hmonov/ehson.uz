export const locales = ['uz-Latn', 'uz-Cyrl', 'ru'] as const;
export type Locale = (typeof locales)[number];
export const defaultLocale: Locale = 'uz-Latn';

export const roles = [
  'DONOR',
  'BENEFICIARY',
  'VOLUNTEER',
  'COMMISSION',
  'RELIGIOUS_ADVISOR',
  'ADMIN',
] as const;
export type Role = (typeof roles)[number];

export const campaignStates = [
  'DRAFT',
  'SUBMITTED',
  'AUTO_CHECKED',
  'REGISTRY_CHECKED',
  'DOCS_VERIFIED',
  'FIELD_VERIFIED',
  'APPROVED',
  'ANNOUNCED',
  'COLLECTING',
  'FUNDED',
  'EXPIRED',
  'CLOSED',
  'REPORTED',
  'REJECTED',
  'SUSPENDED',
] as const;
export type CampaignState = (typeof campaignStates)[number];

export const risks = [
  'LIFE_THREATENING',
  'HEALTH',
  'LIVING_CONDITIONS',
  'OTHER',
] as const;
export type RiskLevel = (typeof risks)[number];
export const donationTypes = [
  'SADAQA',
  'ZAKAT',
  'FITR',
  'FIDYA',
  'VAQF',
] as const;
export type DonationType = (typeof donationTypes)[number];
export const categories = [
  'MEDICAL',
  'HOUSING',
  'FOOD',
  'EDUCATION',
  'STUDENT_CONTRACT',
  'DEBT',
  'OTHER',
] as const;
export type Category = (typeof categories)[number];
export const registryStatuses = ['FOUND', 'NOT_FOUND', 'SKIPPED'] as const;
export type RegistryStatus = (typeof registryStatuses)[number];
