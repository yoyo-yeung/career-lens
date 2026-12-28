import type { CapturePolicy, Projection } from './capturePolicy';

export type PagePosting = Record<string, unknown>;
export type PageSnapshot = {
  url: string;
  title: string;
  postings: PagePosting[];
  pageText: string;
  selectionText: string;
  warnings: string[];
};

// Chrome serializes this function into the active tab's isolated world. Keep all
// runtime dependencies inside the function and pass the allowlist as plain data.
export function readPageSnapshot(policy: CapturePolicy): PageSnapshot {
  const warnings = new Set<string>();
  const blocked =
    'script,style,noscript,template,iframe,object,embed,svg,canvas,form,input,textarea,select,button,nav,footer,aside,[role="navigation"],[role="search"],[role="dialog"],[role="alertdialog"],[role="banner"],[role="complementary"],[contenteditable]:not([contenteditable="false"]),[hidden],[inert],[aria-hidden="true"],[id*="cookie" i],[class*="cookie" i],[aria-label="Account" i],[data-account],[data-user-profile]';
  const blockTags =
    /^(?:ADDRESS|ARTICLE|BLOCKQUOTE|DD|DIV|DL|DT|FIELDSET|H[1-6]|HR|LI|MAIN|OL|P|PRE|SECTION|TABLE|TD|TH|TR|UL)$/;
  const credentialLine =
    /^\s*(?:password|passwd|api[ _-]?key|access[ _-]?token|refresh[ _-]?token|auth(?:orization|entication)?[ _-]?token|session[ _-]?(?:id|token)|cookie|authorization|your (?:email|phone|name)|signed in as|account email|密码|访问令牌|密钥)\s*[:=：]/i;
  const token =
    /\b(?:Bearer\s+[A-Za-z0-9._~+/-]{8,}|sk-(?:or-v1-)?[A-Za-z0-9_-]{16,}|gh[pousr]_[A-Za-z0-9_]{16,}|eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,})\b/g;
  function clean(raw: string, max = policy.maxTextLength) {
    const lines = raw.split(/\r?\n/).filter((line) => {
      if (credentialLine.test(line)) {
        warnings.add('Sensitive-looking text was removed. Review the preview.');
        return false;
      }
      return true;
    });
    let text = lines.join('\n').replace(token, () => {
      warnings.add('Sensitive-looking text was removed. Review the preview.');
      return '[omitted]';
    });
    text = text.replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, () => {
      warnings.add('Email addresses were omitted. Review the preview.');
      return '[email omitted]';
    });
    // Links inside the description can contain access tokens or personal query data.
    text = text.replace(/https?:\/\/[^\s<>"']+/gi, (rawUrl) => {
      try {
        const url = new URL(rawUrl);
        if (url.username || url.password || url.search || url.hash) {
          warnings.add(
            'Link credentials, query strings or fragments were removed.',
          );
          url.username = '';
          url.password = '';
          url.search = '';
          url.hash = '';
          return url.href;
        }
      } catch {
        return '[link omitted]';
      }
      return rawUrl;
    });
    text = text
      .replace(/[\t ]+\n/g, '\n')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
    if (text.length > max)
      warnings.add(
        'Long content was truncated. Use selected text or review the source.',
      );
    return text.slice(0, max);
  }

  function referenceUrl() {
    const url = new URL(location.href);
    if (!['http:', 'https:'].includes(url.protocol))
      throw new Error('Open an HTTP or HTTPS job advertisement first.');
    if (
      /(?:^|\/)(?:login|signin|sign-in|oauth|authenticate|mailbox|inbox|account|settings)(?:\/|$)/i.test(
        url.pathname,
      )
    )
      throw new Error(
        'This looks like an account, authentication or mailbox page. Open the vacancy itself.',
      );
    if (url.pathname.search(token) >= 0)
      throw new Error(
        'This URL contains sensitive-looking values. Open a public vacancy reference.',
      );
    const safe = new URL(url.href);
    safe.username = '';
    safe.password = '';
    safe.hash = '';
    safe.search = '';
    for (const [key, value] of url.searchParams) {
      if (
        policy.vacancyQueryKeys.includes(key.toLowerCase()) &&
        /^[A-Za-z0-9_-]{1,64}$/.test(value) &&
        value.search(token) < 0
      )
        safe.searchParams.append(key, value);
    }
    if (url.href !== safe.href)
      warnings.add(
        'URL credentials, unrelated query parameters and fragments were omitted.',
      );
    return safe.href;
  }

  function visible(element: Element) {
    for (
      let current: Element | null = element;
      current;
      current = current.parentElement
    ) {
      if (current.matches(blocked)) return false;
      const style = getComputedStyle(current);
      if (
        style.display === 'none' ||
        style.visibility === 'hidden' ||
        style.visibility === 'collapse' ||
        style.contentVisibility === 'hidden' ||
        style.opacity === '0'
      )
        return false;
      if (
        current.tagName === 'DETAILS' &&
        !current.hasAttribute('open') &&
        !element.closest('summary')
      )
        return false;
    }
    return true;
  }
  function readVisible(root: Node, ranges?: Range[]) {
    const chunks: string[] = [];
    let size = 0;
    function append(value: string) {
      if (size >= policy.maxTextLength * 2) return;
      chunks.push(value);
      size += value.length;
    }
    function visit(node: Node) {
      if (size >= policy.maxTextLength * 2) return;
      if (ranges && !ranges.some((range) => range.intersectsNode(node))) return;
      if (node.nodeType === Node.TEXT_NODE) {
        if (node.parentElement && !visible(node.parentElement)) return;
        const value = node.nodeValue ?? '';
        if (!ranges) append(value);
        else
          for (const range of ranges) {
            if (!range.intersectsNode(node)) continue;
            append(
              value.slice(
                range.startContainer === node ? range.startOffset : 0,
                range.endContainer === node ? range.endOffset : value.length,
              ),
            );
          }
        return;
      }
      if (!(node instanceof Element) || !visible(node)) return;
      const isBlock = blockTags.test(node.tagName) || node.tagName === 'BR';
      if (isBlock) append('\n');
      for (const child of node.childNodes) visit(child);
      if (isBlock) append('\n');
    }
    visit(root);
    return clean(chunks.join(''));
  }

  function metadataText(value: string) {
    if (!/<(?:!doctype|[a-z][\w:-]*\b)[^>]*>/i.test(value)) return clean(value);
    const template = document.createElement('template');
    template.innerHTML = value;
    template.content
      .querySelectorAll(blocked)
      .forEach((element) => element.remove());
    template.content.querySelectorAll('[style]').forEach((element) => {
      if (
        /display\s*:\s*none|visibility\s*:\s*hidden|opacity\s*:\s*0(?:\s*;|$)/i.test(
          element.getAttribute('style') ?? '',
        )
      )
        element.remove();
    });
    template.content
      .querySelectorAll('p,div,li,br,h1,h2,h3,h4,section,article')
      .forEach((element) => element.append(document.createTextNode('\n')));
    return clean(template.content.textContent ?? '');
  }

  function project(
    value: unknown,
    shape: true | Projection,
    key: string,
    depth = 0,
  ): unknown {
    if (depth > 8 || value === null || value === undefined) return undefined;
    if (typeof value === 'string')
      return key === 'description' ? metadataText(value) : clean(value, 2000);
    if (typeof value === 'number' && Number.isFinite(value)) return value;
    if (Array.isArray(value))
      return value
        .slice(0, 40)
        .map((item) => project(item, shape, key, depth + 1))
        .filter((item) => item !== undefined);
    if (typeof value !== 'object' || shape === true) return undefined;
    const record = value as Record<string, unknown>;
    return Object.fromEntries(
      Object.entries(shape).flatMap(([name, child]) => {
        if (!Object.hasOwn(record, name)) return [];
        const projected = project(record[name], child, name, depth + 1);
        return projected === undefined ? [] : [[name, projected]];
      }),
    );
  }

  const url = referenceUrl();
  const title = clean(document.title, 300);
  const postings: PagePosting[] = [];
  const keys = new Set<string>();
  function find(value: unknown, depth = 0) {
    if (depth > 12 || value === null || typeof value !== 'object') return;
    if (postings.length >= policy.maxPostings) {
      warnings.add(
        'Only the first ' +
          policy.maxPostings +
          ' structured vacancies are shown.',
      );
      return;
    }
    if (Array.isArray(value)) {
      for (const child of value) find(child, depth + 1);
      return;
    }
    const record = value as Record<string, unknown>;
    const types = Array.isArray(record['@type'])
      ? record['@type']
      : [record['@type']];
    if (
      types.some(
        (type) =>
          typeof type === 'string' &&
          /^(?:https?:\/\/schema\.org\/)?JobPosting$/i.test(type),
      )
    ) {
      const projected = project(
        record,
        policy.projection,
        '',
        0,
      ) as PagePosting;
      const posting = { '@type': 'JobPosting', ...projected };
      const signature = JSON.stringify(posting);
      if (!keys.has(signature)) {
        keys.add(signature);
        postings.push(posting);
      }
    }
    if (record['@graph']) find(record['@graph'], depth + 1);
  }
  const scripts = document.querySelectorAll<HTMLScriptElement>(
    'script[type="application/ld+json" i]',
  );
  for (const script of Array.from(scripts).slice(0, 40)) {
    const raw = script.textContent ?? '';
    if (raw.length > 1_000_000) {
      warnings.add('An oversized metadata block was skipped.');
      continue;
    }
    try {
      find(JSON.parse(raw));
    } catch {
      warnings.add('Malformed JSON-LD was skipped.');
    }
  }

  const selection = window.getSelection();
  let selectionText = '';
  if (selection && !selection.isCollapsed && selection.rangeCount) {
    const ranges = Array.from(
      { length: Math.min(selection.rangeCount, 5) },
      (_, index) => selection.getRangeAt(index),
    );
    selectionText = clean(
      ranges
        .map((range) => readVisible(range.commonAncestorContainer, [range]))
        .join('\n'),
    );
  }

  // Explicit job-specific containers take precedence. Avoid the full body, and
  // don't merge multiple separate vacancy cards into one description.
  const specific =
    '[itemtype*="schema.org/JobPosting"],[data-job-description],#job-description,#jobDescription,[class~="job-description"],[class~="jobDescription"],[id="job-details"],[class~="job-details"]';
  const candidates = Array.from(document.querySelectorAll(specific)).filter(
    (element) => visible(element),
  );
  const outermost = candidates.filter(
    (element) =>
      !candidates.some((other) => other !== element && other.contains(element)),
  );
  let pageText = '';
  if (postings.length > 1) {
    /* Avoid reading a combined vacancy listing. */
  } else if (outermost.length === 1) pageText = readVisible(outermost[0]!);
  else if (outermost.length > 1)
    warnings.add(
      'Several job content regions were found. Choose structured metadata or select text for one vacancy.',
    );
  else {
    // Career pages are often published as editorial articles with headings such
    // as "About the role", "What you'll do" and "What we're looking for".
    // Prefer a qualifying article over its containing main region so related
    // recommendations and page chrome do not become part of the description.
    const jobHeadings = [
      /about (?:the|this) role|role overview|about (?:the|this) position|职位介绍|岗位介绍/i,
      /responsibilities|what you(?:['’]ll| will) do|your (?:role|duties)|岗位职责|工作职责/i,
      /qualifications|requirements|what we(?:['’]re| are) looking for|what you(?:['’]ll| will) bring|required skills|任职要求|技能要求/i,
      /how to apply|application process|apply for this job|申请方式/i,
    ];
    function jobRegion(element: Element) {
      const text = readVisible(element);
      const headings = Array.from(
        element.querySelectorAll('h1,h2,h3,h4,[role="heading"]'),
      )
        .filter((heading) => visible(heading))
        .map((heading) => readVisible(heading));
      const sectionSignals = jobHeadings.filter((pattern) =>
        headings.some((heading) => pattern.test(heading)),
      ).length;
      const explicitSignal =
        /\b(?:job description|job title|job reference|responsibilities|qualifications|required skills|employment type|apply for this job|salary)\b|职位描述|岗位职责|任职要求|招聘岗位|薪资/i.test(
          text,
        );
      const jobContext =
        postings.length === 1 ||
        /\b(?:jobs?|careers?|vacanc(?:y|ies)|roles?|positions?|employment|apply|hiring)\b|招聘|职位|岗位/i.test(
          title + ' ' + text,
        );
      return jobContext && (explicitSignal || sectionSignals >= 2) ? text : '';
    }
    const articles = Array.from(
      document.querySelectorAll('article,[role="article"]'),
    ).filter((element) => visible(element));
    const qualifyingArticles = articles
      .map((element) => ({ element, text: jobRegion(element) }))
      .filter((article) => article.text);
    const matchingArticles = qualifyingArticles.filter(
      (article) =>
        !qualifyingArticles.some(
          (other) =>
            other !== article && article.element.contains(other.element),
        ),
    );
    if (matchingArticles.length === 1) pageText = matchingArticles[0]!.text;
    else if (matchingArticles.length > 1)
      warnings.add(
        'Several job articles were found. Choose structured metadata or select text for one vacancy.',
      );
    else {
      const mains = Array.from(
        document.querySelectorAll('main,[role="main"]'),
      ).filter((element) => visible(element));
      const regions = mains.filter(
        (element) =>
          !mains.some((other) => other !== element && other.contains(element)),
      );
      if (regions.length === 1) pageText = jobRegion(regions[0]!);
    }
  }
  if (postings.length > 1)
    warnings.add(
      'Multiple JobPosting entries found. Select one vacancy before transferring.',
    );
  if (!postings.length && !pageText && !selectionText)
    warnings.add(
      'No supported job advertisement was detected. Select the relevant job text on the page and open the extension again.',
    );
  return {
    url,
    title,
    postings,
    pageText,
    selectionText,
    warnings: [...warnings],
  };
}
