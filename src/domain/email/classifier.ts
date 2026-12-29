import type { Status } from '../application';
import {
  emailMessageSchema,
  type EmailMessage,
  type EmailCategory,
} from './models';

export type Classification = {
  category: EmailCategory;
  suggestedStatus?: Status;
  evidence: string[];
  excerpt?: string;
};
type Rule = {
  category: EmailCategory;
  status?: Status;
  evidence: string;
  patterns: RegExp[];
};
const rules: Rule[] = [
  {
    category: 'rejection',
    status: 'Rejected',
    evidence: 'Explicit unsuccessful application or decision not to proceed',
    patterns: [
      /\b(?:application (?:was |has been )?(?:unsuccessful|rejected)|not (?:been )?selected|not (?:be |going to )?(?:proceed(?:ing)?|progress(?:ing)?|move forward)|(?:won't|will not|cannot|unable to) (?:be able to )?(?:offer you (?:a |the )?(?:job|role|position)|proceed|progress|move forward)|decided to (?:pursue|move forward with|proceed with) other candidates|position has been filled|regret to inform you.{0,70}(?:unsuccessful|not|unable))\b/i,
    ],
  },
  {
    category: 'offer',
    status: 'Offer',
    evidence: 'Explicit employment offer',
    patterns: [
      /\boffer you (?:the |a |an )?(?:(?!(?:chance|opportunity|interview|assessment|test|feedback|discussion)\b)[\p{L}\p{N}'’()-]+\s+){0,8}(?:role|position|job|employment)\b(?!\s+(?:interview|assessment|search|application))/iu,
      /\b(?:offer of employment|(?:formal|conditional|job|employment) offer(?: letter)?|offer letter (?:attached|for))\b/i,
    ],
  },
  {
    category: 'interview-rescheduling',
    status: 'Interview',
    evidence: 'Interview scheduling change requested or confirmed',
    patterns: [
      /\b(?:(?:reschedul\w*|postpon\w*|rearrang\w*|move|moved).{0,50}interview|interview.{0,60}(?:reschedul\w*|postpon\w*|rearrang\w*|moved|new time|new date|different time)|new interview (?:time|date))\b/i,
    ],
  },
  {
    category: 'interview-invitation',
    status: 'Interview',
    evidence: 'Explicit interview invitation or scheduling request',
    patterns: [
      /\b(?:interview invitation|offer you (?:an? )?interview|invite you (?:to|for|to attend) (?:an? |the )?interview|(?:schedule|arrange|book|attend|join|confirm|conduct) (?:an? |your |the )?(?:(?:first|second|final|technical|video|phone|onsite|on-site) )?interview|interview (?:is scheduled|has been scheduled|confirmation|slot)|(?:interview|meet) with (?:our|the) (?:hiring|recruitment) team)\b/i,
    ],
  },
  {
    category: 'assessment-invitation',
    status: 'Assessment',
    evidence: 'Request to complete a recruitment assessment',
    patterns: [
      /\b(?:assessment invitation|(?:invite|invited|ask|asked|request) you (?:to )?(?:complete|take|undertake|participate in) (?:an? |the )?(?:(?:online|technical|coding|skills|written) )?(?:assessment|test|challenge)|(?:complete|take|submit|finish|undertake) (?:an? |the |your )?(?:(?:online|technical|coding|skills|written|take-home) )?(?:assessment|coding challenge|technical test|skills test|take-home task)|(?:coding challenge|technical assessment|online assessment|take-home task) (?:invitation|due|by|link))\b/i,
    ],
  },
  {
    category: 'interview-feedback',
    evidence: 'Feedback about a previous interview',
    patterns: [
      /\b(?:interview feedback|feedback (?:from|on|following|after) (?:the |your )?interview|(?:following|after) your interview.{0,80}(?:feedback|impressed|strengths|improve)|(?:feedback|comments) from (?:the|our) interview(?:ers| panel))\b/i,
    ],
  },
  {
    category: 'under-review',
    status: 'Under review',
    evidence: 'Application is currently being reviewed',
    patterns: [
      /\b(?:application(?: for [^.!?;\n]{1,90}?)?\s+(?:(?:is currently|is|remains|currently)\s+)?under review|application (?:is |currently )?being reviewed|(?:currently|now) reviewing your application|your application (?:has progressed|has moved) to (?:the )?review|application review in progress)\b/i,
    ],
  },
  {
    category: 'acknowledgement',
    status: 'Acknowledged',
    evidence: 'Receipt of an application confirmed',
    patterns: [
      /\b(?:thank you (?:again )?for (?:applying|submitting your application|your application)|thanks for applying|(?:we have|we've got|we've received|we have received|we got) your application|(?:we have |we've |we )?received your application|(?:your )?application (?:has been |was )?received|confirm(?:ation of)? (?:the )?receipt of your application|application acknowledgement|application submission confirmation|application submitted successfully)\b/i,
    ],
  },
  {
    category: 'recruiter-enquiry',
    status: 'Recruiter contacted',
    evidence: 'Recruiter is enquiring about interest or availability',
    patterns: [
      /\b(?:are you (?:open to|interested in) (?:a |new |this |another )?(?:job|role|position|opportunit\w*)|(?:came across|found|reviewed|saw) your (?:profile|cv|résumé|resume)|(?:reaching out|contacting you).{0,60}(?:role|vacancy|opportunity)|recruiter enquiry|(?:discuss|chat about|speak about) (?:a |the |this )?(?:job|role|position|opportunity))\b/i,
    ],
  },
];

// Ignore conventional reply/forward blocks, signatures and quoted lines. The
// newest statement, rather than a quoted old status, is the classification input.
export function currentMessageText(content: string) {
  const lines: string[] = [];
  for (const line of content.replace(/\r\n?/g, '\n').split('\n')) {
    if (
      /^\s*(?:[-_]{2,}\s*(?:original message|forwarded message)|on .{0,220}wrote:|begin forwarded message:|--\s*$)/i.test(
        line,
      )
    )
      break;
    if (/^\s*>/.test(line)) continue;
    lines.push(line);
  }
  return lines.join('\n');
}
const recruitmentContext =
  /\b(?:job|vacanc(?:y|ies)|hiring|recruit(?:er|ment|ing)|candidate|position|interview|résumé|resume|cv|employment|application to|applying for|application for|assessment invitation|coding challenge|offer letter|job offer)\b/i;
const negativePrefix =
  /\b(?:not|never|no|without|cannot|can't|couldn't|won't|will not|did not|haven't|hasn't|have not|has not|unable to|do not|don't)\b[^.!?;\n]{0,35}$/i;
const hypothetical =
  /\b(?:if|whether|might|may|potential|possible)\b[^.!?;\n]{0,24}$/i;
// A reply can carry an old positive subject while explicitly withdrawing or
// negating that event in the current message body.
const bodyDenials: Partial<Record<EmailCategory, RegExp>> = {
  acknowledgement:
    /\b(?:not|never|haven't|hasn't|have not|has not)\s+(?:yet\s+)?received (?:your|the) application\b|\bapplication (?:has |was )?not (?:yet )?received\b/i,
  'under-review':
    /\b(?:not|no longer|never)\s+(?:currently\s+)?(?:under review|being reviewed)\b/i,
  'interview-invitation':
    /\b(?:no interview (?:is )?required|interview (?:is |has been )?cancelled|interview (?:is |has been )?canceled|(?:will not|won't|cannot) (?:be able to )?invite you to (?:an? )?interview)\b/i,
  'assessment-invitation':
    /\b(?:no assessment (?:is )?required|assessment (?:is )?not required|(?:do not|don't) need to complete (?:an? |the )?assessment)\b/i,
  offer:
    /\b(?:no (?:job |employment )?offer (?:has been|was|is being) made|(?:job |employment )?offer (?:has been|was) withdrawn)\b/i,
};
function matchedExcerpt(rule: Rule, text: string) {
  for (const pattern of rule.patterns) {
    const match = new RegExp(pattern.source, pattern.flags + 'g');
    for (const found of text.matchAll(match)) {
      if (bodyDenials[rule.category]?.test(found[0])) continue;
      const prefix = text.slice(Math.max(0, found.index! - 60), found.index);
      const suffix = text.slice(
        found.index! + found[0].length,
        found.index! + found[0].length + 45,
      );
      if (
        negativePrefix.test(prefix) ||
        hypothetical.test(prefix) ||
        /^\s*(?:is |was |are )?(?:not required|not available|not confirmed|isn't confirmed|has been cancelled|has been canceled)/i.test(
          suffix,
        )
      )
        continue;
      if (rule.category === 'rejection' && /^(?:\s*\?|\s*yet\b)/i.test(suffix))
        continue;
      if (rule.category === 'offer') {
        const futureOffer =
          /\b(?:if (?:you are |you’re |you're )?successful|if selected|may receive|will receive|will make|will send|before (?:making|receiving))\b[^.!?;\n]{0,80}$/i.test(
            prefix,
          ) || /\b(?:will|may|might|could)\s*$/i.test(prefix);
        const genericProcessMention =
          !/^offer you\b/i.test(found[0]) &&
          /\b(?:next steps|(?:recruitment|hiring|selection|application) process|process (?:includes|involves|consists of)|followed by)\b[^.!?;\n]{0,80}$/i.test(
            prefix,
          );
        if (futureOffer || genericProcessMention) continue;
      }
      if (
        rule.category === 'offer' &&
        /^\s*(?:(?:of )?(?:a |an |the )?(?:special )?(?:discount|sale|coupon|voucher|promotion|subscription|trial|deal)|is not|was not|has been withdrawn|(?:process|stage|policy|guidelines)\b|if (?:successful|selected))/i.test(
          suffix,
        )
      )
        continue;
      return found[0].slice(0, 180);
    }
  }
  return undefined;
}
const hasMatch = (rule: Rule, text: string) =>
  Boolean(matchedExcerpt(rule, text));
export class EmailClassifier {
  classify(input: EmailMessage): Classification {
    const message = emailMessageSchema.parse(input);
    const subject = message.subject.replace(/^(?:(?:re|fw|fwd)\s*:\s*)+/i, '');
    const body = currentMessageText(message.content);
    // Body evidence takes precedence over reply subjects carrying old statuses.
    const bodyMatches = rules.filter((rule) => hasMatch(rule, body));
    const subjectMatches =
      /^\s*(?:re|fw|fwd)\s*:/i.test(message.subject) && body.trim()
        ? []
        : rules.filter(
            (rule) =>
              hasMatch(rule, subject) &&
              !bodyDenials[rule.category]?.test(body),
          );
    const subjectOutcomes = subjectMatches.filter(
      (rule) => rule.category === 'offer' || rule.category === 'rejection',
    );
    const bodyHasOutcome = bodyMatches.some(
      (rule) => rule.category === 'offer' || rule.category === 'rejection',
    );
    const matches = bodyMatches.length
      ? subjectOutcomes.length &&
        (bodyHasOutcome ||
          bodyMatches.every(
            (rule) =>
              rule.category === 'acknowledgement' ||
              rule.category === 'under-review',
          ))
        ? [...subjectOutcomes, ...bodyMatches]
        : bodyMatches
      : subjectMatches;
    const context =
      recruitmentContext.test(subject + '\n' + body) ||
      /\b(?:your application|thanks for applying|application received)\b/i.test(
        subject + '\n' + body,
      );
    const terminalConflict =
      matches.some((rule) => rule.category === 'offer') &&
      matches.some((rule) => rule.category === 'rejection');
    if (terminalConflict)
      return {
        category: 'uncertain',
        evidence: [
          'Conflicting offer and rejection language in the current message. Review manually.',
        ],
      };
    const winner = matches[0];
    if (
      winner &&
      (context || ['acknowledgement', 'under-review'].includes(winner.category))
    ) {
      const bodyExcerpt = matchedExcerpt(winner, body);
      const excerpt = bodyExcerpt ?? matchedExcerpt(winner, subject);
      return {
        category: winner.category,
        ...(excerpt ? { excerpt } : {}),
        ...(winner.status ? { suggestedStatus: winner.status } : {}),
        evidence: [
          winner.evidence,
          bodyExcerpt
            ? 'Evidence appears in the current message body.'
            : 'Evidence appears in the subject.',
        ],
      };
    }
    if (context) {
      if (
        /\b(?:maybe|possibly|not sure|whether|unclear|might|may|if selected|not yet|pending decision)\b/i.test(
          body + ' ' + subject,
        )
      ) {
        return {
          category: 'uncertain',
          evidence: [
            'Recruitment context with conditional or uncertain outcome language.',
          ],
        };
      }
      return {
        category: 'general-recruitment',
        evidence: [
          'Recruitment context detected, with no clear status-changing statement.',
        ],
      };
    }
    return {
      category: 'unrelated',
      evidence: [
        'No clear recruitment context or actionable recruitment event detected.',
      ],
    };
  }
}
