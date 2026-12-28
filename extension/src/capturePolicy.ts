// The allowlist mirrors the fields consumed by StructuredMetadataExtractor.
// It is passed as plain data into the isolated, one-shot capture function.
export type Projection = { readonly [key: string]: true | Projection };
export const jobPostingProjection = {
  title: true,
  name: true,
  description: true,
  hiringOrganization: { name: true },
  identifier: { value: true },
  baseSalary: {
    currency: true,
    value: { minValue: true, maxValue: true, value: true, unitText: true },
  },
  jobLocation: {
    name: true,
    address: {
      streetAddress: true,
      addressLocality: true,
      addressRegion: true,
      postalCode: true,
      addressCountry: { name: true },
    },
  },
  jobLocationType: true,
  employmentType: true,
  experienceRequirements: { monthsOfExperience: true },
  requiredSkills: true,
  skills: true,
  desirableSkills: true,
  visaSponsorship: true,
  validThrough: true,
} as const satisfies Projection;

export const capturePolicy = {
  projection: jobPostingProjection,
  maxTextLength: 60_000,
  maxPostings: 20,
  vacancyQueryKeys: [
    'jobid',
    'currentjobid',
    'job_id',
    'gh_jid',
    'vacancyid',
    'requisitionid',
    'positionid',
    'jk',
  ],
};
export type CapturePolicy = typeof capturePolicy;
