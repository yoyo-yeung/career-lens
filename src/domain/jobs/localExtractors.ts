import { z } from 'zod';
import {
  addFinding,
  advertisementText,
  emptyExtraction,
  findJobPosting,
  type Capture,
  type Extraction,
  type ExtractedFields,
} from './source';
import type { ExtractionField } from './captureSchema';

export interface JobExtractor {
  extract(
    capture: Capture,
    signal?: AbortSignal,
  ): Extraction | Promise<Extraction>;
}

const provider = 'rules' as const;
export function salaryPeriod(text: string): ExtractedFields['salaryPeriod'] {
  if (/hour(?:ly)?\b|\/\s*h(?:r)?\b|每小时|时薪/i.test(text)) return 'Hourly';
  if (/\bday\b|daily|\/\s*d\b|每日|日薪/i.test(text)) return 'Daily';
  if (/\bweek\b|weekly|每周|周薪/i.test(text)) return 'Weekly';
  if (/\bmonth\b|monthly|\/\s*mo\b|每月|月薪|元\/月/i.test(text))
    return 'Monthly';
  if (/\byear\b|yearly|annual|annum|\bp\.?a\.?\b|每年|年薪|元\/年/i.test(text))
    return 'Annual';
}
export function salaryCurrency(text: string): string | undefined {
  const code = /\b(GBP|USD|EUR|CAD|AUD|NZD|CHF|CNY|JPY|INR|HKD|SGD|RMB)\b/i
    .exec(text)?.[1]
    ?.toUpperCase();
  if (code) return code === 'RMB' ? 'CNY' : code;
  if (/£/.test(text)) return 'GBP';
  if (/€/.test(text)) return 'EUR';
  if (/US\$/.test(text)) return 'USD';
  if (/CA\$|C\$/.test(text)) return 'CAD';
  if (/AU\$|A\$/.test(text)) return 'AUD';
  if (/人民币/.test(text)) return 'CNY';
}
const moneyToken =
  '(\\d{1,3}(?:,\\d{3})+(?:\\.\\d+)?|\\d+(?:\\.\\d+)?)(?:\\s*([kK千万元]))?';
function amount(value: string, unit?: string) {
  const number = Number(value.replace(/,/g, ''));
  return (
    number * (unit === '万' ? 10000 : /[kK千]/.test(unit ?? '') ? 1000 : 1)
  );
}
export function parseSalary(text: string): ExtractedFields {
  const result: ExtractedFields = {};
  const salaryLabel =
    /\b(?:salary|pay rate|compensation|wage)\b|薪资|薪酬|工资|年薪|月薪|时薪/i.exec(
      text,
    );
  if (salaryLabel) {
    const prefix = text.slice(0, salaryLabel.index);
    if (/expected|expectation|期望/i.test(prefix)) return result;
    text = text.slice(salaryLabel.index);
  } else if (
    !/^\s*(?:(?:up to|from|starting at)\s+)?(?:[£€$¥￥]|(?:US|CA|AU|C|A)\$|(?:GBP|USD|EUR|CAD|AUD|NZD|CHF|CNY|RMB|JPY|HKD|SGD|INR)\b|人民币)/i.test(
      text,
    )
  ) {
    return result;
  }
  // Only parse an explicit salary or currency expression, never unrelated years,
  // personal expectations, bonuses, OTE or benefits.
  if (
    /\b(?:expected|expectation|bonus|commission|ote|equity|benefits?)\b|期望|奖金/i.test(
      text,
    ) ||
    !/salary|pay rate|compensation|wage|薪资|薪酬|工资|年薪|月薪|时薪|[£€$¥￥]|\b(?:GBP|USD|EUR|CAD|AUD|CNY|RMB|JPY|HKD|SGD|INR)\b/i.test(
      text,
    )
  )
    return result;
  if (
    !/[£€$¥￥]|\b(?:GBP|USD|EUR|CAD|AUD|CNY|RMB|JPY|HKD|SGD|INR)\b|人民币/i.test(
      text,
    ) &&
    !/(?:salary|pay rate|compensation|wage|薪资|薪酬|工资|年薪|月薪|时薪)\s*[:：]?\s*(?:(?:up to|from|starting at|minimum|maximum|at least|at most)\s+)?\d/i.test(
      text,
    )
  )
    return result;
  const cleaned = text.replace(
    /\b(?:GBP|USD|EUR|CAD|AUD|NZD|CHF|CNY|JPY|INR|HKD|SGD|RMB)\b|(?:US|CA|AU|C|A)?[$£€¥￥]|人民币/gi,
    '',
  );
  const range = new RegExp(
    moneyToken + '\\s*(?:[-–—~～至到]|\\bto\\b)\\s*' + moneyToken,
    'i',
  ).exec(cleaned);
  if (range) {
    const a = amount(range[1]!, range[2] ?? range[4]);
    const b = amount(range[3]!, range[4] ?? range[2]);
    if (a <= b) {
      result.salaryMin = a;
      result.salaryMax = b;
    }
  } else {
    const single = new RegExp(moneyToken, 'i').exec(cleaned);
    if (single) {
      const n = amount(single[1]!, single[2]);
      if (/up to|maximum|at most|最高|以内/i.test(cleaned))
        result.salaryMax = n;
      else if (/from|starting at|minimum|at least|起薪|以上/i.test(cleaned))
        result.salaryMin = n;
      else {
        result.salaryMin = n;
        result.salaryMax = n;
      }
    }
  }
  if (result.salaryMin !== undefined || result.salaryMax !== undefined) {
    result.salaryCurrency = salaryCurrency(text);
    result.salaryPeriod = salaryPeriod(text);
  }
  return result;
}
export function workingArrangement(
  text: string,
): ExtractedFields['workingArrangement'] {
  if (
    /\b(?:no|not)\s+(?:fully\s+)?remote\b|remote\s+(?:not|unavailable)|不支持远程/i.test(
      text,
    )
  )
    return undefined;
  if (/\b(?:remote\s+or\s+hybrid|hybrid\s+or\s+remote)\b/i.test(text))
    return undefined;
  if (/\bhybrid\b|混合办公|混合工作/i.test(text)) return 'Hybrid';
  if (/\bremote\b|work from home|远程办公|远程工作/i.test(text))
    return 'Remote';
  if (/\bon[ -]?site\b|office[ -]based|现场办公|办公室办公/i.test(text))
    return 'On-site';
}
export function deadlineDate(text: string) {
  const iso = /\b(\d{4})[-/年](\d{1,2})[-/月](\d{1,2})(?:日|(?=\D|$))/.exec(
    text,
  );
  const value =
    iso &&
    [iso[1], iso[2]!.padStart(2, '0'), iso[3]!.padStart(2, '0')].join('-');
  if (value && z.string().date().safeParse(value).success) return value;
  const named =
    /\b(\d{1,2})\s+(January|February|March|April|May|June|July|August|September|October|November|December)\s+(\d{4})\b/i.exec(
      text,
    );
  if (named) {
    const months = [
      'january',
      'february',
      'march',
      'april',
      'may',
      'june',
      'july',
      'august',
      'september',
      'october',
      'november',
      'december',
    ];
    const date = [
      named[3],
      String(months.indexOf(named[2]!.toLowerCase()) + 1).padStart(2, '0'),
      named[1]!.padStart(2, '0'),
    ].join('-');
    if (z.string().date().safeParse(date).success) return date;
  }
}
export function splitSkills(text: string) {
  return text
    .split(/[,;，；、\n]/)
    .map((item) => item.replace(/^\s*[-•*]\s*/, '').trim())
    .filter(Boolean);
}
const labels: Partial<Record<ExtractionField, RegExp>> = {
  company:
    /^(?:company|employer|organisation|organization|hiring organi[sz]ation|公司|雇主|招聘单位)\s*[:：]\s*(.+)$/i,
  jobTitle:
    /^(?:job title|position|role|title|职位|岗位|职务)\s*[:：]\s*(.+)$/i,
  jobReference:
    /^(?:job (?:reference|ref|id)|vacancy (?:reference|id)|requisition (?:id|number)|reference|职位编号|岗位编号)\s*[:：]\s*(.+)$/i,
  location:
    /^(?:job location|location|office location|工作地点|地点)\s*[:：]\s*(.+)$/i,
  employmentType:
    /^(?:employment type|contract type|job type|雇佣类型|工作性质)\s*[:：]\s*(.+)$/i,
  experienceLevel:
    /^(?:experience level|experience|seniority|经验要求|工作经验|经验)\s*[:：]\s*(.+)$/i,
  visaSponsorship:
    /^(?:visa sponsorship|sponsorship|work visa|签证担保|签证支持)\s*[:：]\s*(.+)$/i,
};
const skillHeadings = {
  requiredSkills:
    /^(?:required skills|essential skills|requirements|must have|required qualifications|必备技能|岗位要求|任职要求)\s*[:：]?\s*(.*)$/i,
  desirableSkills:
    /^(?:desirable skills|preferred skills|nice to have|preferred qualifications|加分项|优先技能|优先条件)\s*[:：]?\s*(.*)$/i,
};
export class RuleBasedJobExtractor implements JobExtractor {
  extract(capture: Capture) {
    const result = emptyExtraction();
    const lines = advertisementText(capture.originalDescription ?? '')
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean);
    for (const line of lines) {
      for (const [field, pattern] of Object.entries(labels)) {
        const value = pattern.exec(line)?.[1]?.trim();
        if (value)
          addFinding(result, field as ExtractionField, value, line, provider);
      }
      // Common unlabelled heading, e.g. "Software Engineer at Example Ltd".
      const headline =
        /^([^:]{2,90}\b(?:engineer|developer|designer|analyst|manager|assistant|consultant|specialist|scientist|researcher|coordinator|architect|administrator))\s+(?:at|@)\s+([^.!?]{2,100})$/i.exec(
          line,
        );
      if (headline) {
        addFinding(result, 'jobTitle', headline[1], line, provider, true);
        addFinding(result, 'company', headline[2], line, provider, true);
      }
      const salary = parseSalary(line);
      for (const key of [
        'salaryMin',
        'salaryMax',
        'salaryCurrency',
        'salaryPeriod',
      ] as const)
        addFinding(
          result,
          key,
          salary[key],
          line,
          provider,
          !/salary|薪资|工资|薪酬|年薪|月薪|时薪/i.test(line),
        );
      if (
        /^(?:work(?:ing)? (?:arrangement|mode|location)|workplace|工作模式|办公方式)\s*[:：]|^(?:job location|location|工作地点)\s*[:：]\s*(?:remote|hybrid|on[- ]?site|远程办公|混合办公)\b|^(?:remote|hybrid|on[- ]?site|远程办公|混合办公)\s*$|\b(?:this (?:is|role is)|role (?:is|offers)|position is)\s+(?:a\s+)?(?:fully\s+)?(?:remote|hybrid|on[- ]?site)/i.test(
          line,
        )
      ) {
        addFinding(
          result,
          'workingArrangement',
          workingArrangement(line),
          line,
          provider,
        );
      }
      if (
        /^(?:application deadline|closing date|apply by|deadline|截止日期|申请截止)\s*[:：]?/i.test(
          line,
        )
      )
        addFinding(result, 'deadline', deadlineDate(line), line, provider);
      if (
        /\b(?:visa sponsorship (?:is )?(?:available|provided|offered|not available|not provided|not offered)|no visa sponsorship|we (?:cannot|can) sponsor|unable to (?:offer|provide) (?:visa )?sponsorship)\b|(?:提供|不提供)签证(?:担保|支持)/i.test(
          line,
        )
      )
        addFinding(result, 'visaSponsorship', line, line, provider);
      if (
        /^(?:full[- ]time|part[- ]time|permanent|fixed[- ]term|contract|internship|全职|兼职|实习)$/i.test(
          line,
        )
      )
        addFinding(result, 'employmentType', line, line, provider);
    }
    for (const [field, heading] of Object.entries(skillHeadings)) {
      const items: string[] = [];
      const evidence: string[] = [];
      let collecting = false;
      for (const line of lines) {
        const match = heading.exec(line);
        if (match && (!match[1] || /[:：]/.test(line))) {
          collecting = true;
          evidence.push(line);
          if (match[1]?.trim()) items.push(...splitSkills(match[1]));
          continue;
        }
        if (!collecting) continue;
        if (/^[-•*]\s+/.test(line)) {
          items.push(...splitSkills(line));
          evidence.push(line);
        } else collecting = false;
      }
      addFinding(
        result,
        field as ExtractionField,
        [...new Set(items)],
        evidence.join('\n'),
        provider,
      );
    }
    return result;
  }
}

const textOrList = z.union([z.string(), z.array(z.string())]);
const addressSchema = z.object({
  streetAddress: z.string().optional(),
  addressLocality: z.string().optional(),
  addressRegion: z.string().optional(),
  postalCode: z.string().optional(),
  addressCountry: z
    .union([z.string(), z.object({ name: z.string() })])
    .optional(),
});
const placeSchema = z.object({
  name: z.string().optional(),
  address: z.union([z.string(), addressSchema]).optional(),
});
const monetaryNumber = z.union([
  z.number(),
  z
    .string()
    .regex(/^\d+(?:\.\d+)?$/)
    .transform(Number),
]);
const moneySchema = z.object({
  currency: z.string().optional(),
  value: z
    .union([
      monetaryNumber,
      z.object({
        minValue: monetaryNumber.optional(),
        maxValue: monetaryNumber.optional(),
        value: monetaryNumber.optional(),
        unitText: z.string().optional(),
      }),
    ])
    .optional(),
});
const identifierSchema = z.union([
  z.string(),
  z.number(),
  z.object({ value: z.union([z.string(), z.number()]) }),
]);
const organizationSchema = z.union([
  z.string(),
  z.object({ name: z.string() }),
]);
function parsed<S extends z.ZodTypeAny>(
  schema: S,
  value: unknown,
  name: string,
  result: Extraction,
): z.output<S> | undefined {
  if (value === undefined || value === null) return;
  const checked = schema.safeParse(value);
  if (checked.success) return checked.data;
  result.warnings.push('Invalid structured ' + name + ' ignored.');
}
function locationText(place: z.infer<typeof placeSchema>) {
  const address = place.address;
  if (typeof address === 'string') return address;
  if (!address) return place.name;
  return [
    address.streetAddress,
    address.addressLocality,
    address.addressRegion,
    address.postalCode,
    typeof address.addressCountry === 'object'
      ? address.addressCountry.name
      : address.addressCountry,
  ]
    .filter(Boolean)
    .join(', ');
}
export class StructuredMetadataExtractor implements JobExtractor {
  extract(capture: Capture) {
    const result = emptyExtraction();
    if (!capture.metadata) return result;
    const posting = findJobPosting(capture.metadata);
    const add = (
      field: ExtractionField,
      value: unknown,
      path: string,
      uncertain = false,
    ) =>
      addFinding(
        result,
        field,
        value,
        path +
          ': ' +
          (Array.isArray(value) ? value.join(', ') : String(value ?? '')),
        'structured',
        uncertain,
      );
    const text = (key: string) => parsed(z.string(), posting[key], key, result);
    const organization = parsed(
      organizationSchema,
      posting.hiringOrganization,
      'hiringOrganization',
      result,
    );
    add(
      'company',
      typeof organization === 'string' ? organization : organization?.name,
      'hiringOrganization.name',
    );
    add('jobTitle', text('title') ?? text('name'), 'title');
    const id = parsed(
      identifierSchema,
      posting.identifier,
      'identifier',
      result,
    );
    add(
      'jobReference',
      id === undefined
        ? undefined
        : String(typeof id === 'object' ? id.value : id),
      'identifier',
    );
    add('jobUrl', text('url'), 'url');
    const places = parsed(
      z.union([placeSchema, z.array(placeSchema), z.string()]),
      posting.jobLocation,
      'jobLocation',
      result,
    );
    add(
      'location',
      typeof places === 'string'
        ? places
        : places &&
            [places].flat().map(locationText).filter(Boolean).join('; '),
      'jobLocation',
    );
    const arrangement = text('jobLocationType');
    add(
      'workingArrangement',
      arrangement?.toUpperCase() === 'TELECOMMUTE'
        ? 'Remote'
        : arrangement && workingArrangement(arrangement),
      'jobLocationType',
    );
    const employment = parsed(
      textOrList,
      posting.employmentType,
      'employmentType',
      result,
    );
    add(
      'employmentType',
      Array.isArray(employment) ? employment.join(', ') : employment,
      'employmentType',
    );
    const experience = parsed(
      z.union([
        z.string(),
        z.object({ monthsOfExperience: z.number().nonnegative() }),
      ]),
      posting.experienceRequirements,
      'experienceRequirements',
      result,
    );
    add(
      'experienceLevel',
      typeof experience === 'object'
        ? experience.monthsOfExperience + ' months of experience'
        : experience,
      'experienceRequirements',
    );
    const skills = parsed(
      textOrList,
      posting.requiredSkills ?? posting.skills,
      'skills',
      result,
    );
    add(
      'requiredSkills',
      typeof skills === 'string' ? splitSkills(skills) : skills,
      posting.requiredSkills ? 'requiredSkills' : 'skills',
      !posting.requiredSkills,
    );
    const desirable = parsed(
      textOrList,
      posting.desirableSkills,
      'desirableSkills',
      result,
    );
    add(
      'desirableSkills',
      typeof desirable === 'string' ? splitSkills(desirable) : desirable,
      'desirableSkills',
    );
    add('visaSponsorship', text('visaSponsorship'), 'visaSponsorship');
    add('deadline', deadlineDate(text('validThrough') ?? ''), 'validThrough');
    const money = parsed(moneySchema, posting.baseSalary, 'baseSalary', result);
    const value = money?.value;
    if (typeof value === 'number') {
      add('salaryMin', value, 'baseSalary.value');
      add('salaryMax', value, 'baseSalary.value');
    } else if (value) {
      if (
        value.minValue !== undefined &&
        value.maxValue !== undefined &&
        value.minValue > value.maxValue
      )
        result.warnings.push('Invalid structured salary range ignored.');
      else {
        add(
          'salaryMin',
          value.minValue ?? value.value,
          'baseSalary.value.minValue',
        );
        add(
          'salaryMax',
          value.maxValue ?? value.value,
          'baseSalary.value.maxValue',
        );
      }
      add(
        'salaryPeriod',
        value.unitText && salaryPeriod(value.unitText),
        'baseSalary.value.unitText',
      );
    }
    add(
      'salaryCurrency',
      money?.currency?.toUpperCase(),
      'baseSalary.currency',
    );
    return result;
  }
}
