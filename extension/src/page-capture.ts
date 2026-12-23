// This function is injected only after the popup's Capture button is pressed.
// Keep it self-contained: scripting.executeScript serializes the function.
export function captureActivePosting() {
  const blocked =
    'script,style,noscript,template,iframe,object,embed,svg,nav,footer,header,aside,dialog,details:not([open]),form,input,textarea,select,button,[contenteditable],[hidden],[aria-hidden="true"],[role="dialog"],[role="textbox"],[role="alertdialog"],[role="log"],[role="navigation"],[role="complementary"],[aria-label*="chat" i],[aria-label*="messages" i]';
  const toObject = (value: unknown): Record<string, unknown> =>
    value !== null && typeof value === "object" && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : {};
  const array = (value: unknown) =>
    Array.isArray(value) ? value : value === undefined ? [] : [value];
  const str = (value: unknown) =>
    typeof value === "string" && value.trim()
      ? value.trim().slice(0, 4000)
      : undefined;
  const scalar = (value: unknown) =>
    typeof value === "number" && Number.isFinite(value) && value >= 0
      ? value
      : str(value);
  const strings = (value: unknown) =>
    Array.isArray(value)
      ? value.map(str).filter(Boolean).slice(0, 50)
      : str(value);
  const normalizedUrl = (value: string) => {
    try {
      const url = new URL(value, location.href);
      if (
        !["http:", "https:"].includes(url.protocol) ||
        url.username ||
        url.password
      )
        return;
      url.search = "";
      url.hash = "";
      return url.href;
    } catch {
      return;
    }
  };
  const url = normalizedUrl(location.href);
  if (!url)
    return {
      error:
        "This page cannot be captured. Open an HTTP or HTTPS job advertisement.",
    };
  // Avoid account and mailbox pages, including common authenticated messaging routes.
  if (
    /(?:^|[/.-])(?:mail|webmail|inbox|messages|messaging|chat|login|signin|sign-in|auth|oauth|account|settings)(?:[/.-]|$)/i.test(
      new URL(url).hostname + new URL(url).pathname,
    )
  )
    return {
      error:
        "This page appears to contain private account or messaging content. Capture a job advertisement instead.",
    };
  function hidden(element: Element) {
    const style = getComputedStyle(element);
    return (
      element.matches(blocked) ||
      style.display === "none" ||
      style.visibility === "hidden" ||
      style.visibility === "collapse" ||
      style.opacity === "0"
    );
  }
  function withinHidden(node: Element | null) {
    for (let element = node; element; element = element.parentElement)
      if (hidden(element)) return true;
    return false;
  }
  function visibleText(root: Element) {
    if (withinHidden(root)) return "";
    const parts: string[] = [];
    function visit(node: Node) {
      if (node.nodeType === Node.TEXT_NODE) {
        parts.push(node.textContent ?? "");
        return;
      }
      if (!(node instanceof Element) || hidden(node)) return;
      const block =
        /^(?:P|DIV|SECTION|ARTICLE|MAIN|LI|H[1-6]|UL|OL|BR|TR|DL|DT|DD)$/.test(
          node.tagName,
        );
      if (block) parts.push("\n");
      node.childNodes.forEach(visit);
      if (block) parts.push("\n");
    }
    visit(root);
    return parts
      .join("")
      .replace(/[ \t]+/g, " ")
      .replace(/ *\n */g, "\n")
      .replace(/\n{3,}/g, "\n\n")
      .trim()
      .slice(0, 150_000);
  }
  function plainDescription(value: unknown) {
    if (typeof value !== "string") return;
    const template = document.createElement("template");
    template.innerHTML = value.slice(0, 200_000);
    template.content.querySelectorAll(blocked).forEach((el) => el.remove());
    template.content
      .querySelectorAll("br,p,div,li,h1,h2,h3,h4,section,article")
      .forEach((el) => el.append("\n"));
    return template.content.textContent?.trim().slice(0, 150_000) || undefined;
  }
  const postings: Record<string, unknown>[] = [];
  function walk(value: unknown, depth = 0) {
    if (depth > 12 || postings.length >= 100) return;
    if (Array.isArray(value)) {
      value.slice(0, 100).forEach((v) => walk(v, depth + 1));
      return;
    }
    const obj = toObject(value);
    if (
      array(obj["@type"]).some(
        (t) =>
          t === "JobPosting" ||
          t === "https://schema.org/JobPosting" ||
          t === "http://schema.org/JobPosting",
      )
    )
      postings.push(obj);
    walkChild(obj["@graph"]);
    walkChild(obj.mainEntity);
    function walkChild(child: unknown) {
      if (child !== undefined) walk(child, depth + 1);
    }
  }
  for (const script of document.querySelectorAll(
    'script[type="application/ld+json"]',
  )) {
    const text = script.textContent ?? "";
    if (text.length > 500_000) continue;
    try {
      walk(JSON.parse(text));
    } catch {
      /* Invalid metadata does not prevent manual capture. */
    }
  }
  const matching = postings.filter(
    (p) => typeof p.url === "string" && normalizedUrl(p.url) === url,
  );
  let chosen =
    postings.length === 1
      ? postings[0]
      : matching.length === 1
        ? matching[0]
        : undefined;
  const selection = window.getSelection();
  let selected = "";
  if (selection && !selection.isCollapsed && selection.rangeCount) {
    const range = selection.getRangeAt(0);
    const root = range.commonAncestorContainer;
    const rootElement = root instanceof Element ? root : root.parentElement;
    if (rootElement && !withinHidden(rootElement)) {
      const walker = document.createTreeWalker(
        rootElement,
        NodeFilter.SHOW_ELEMENT,
      );
      let safe = true;
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        if (
          node instanceof Element &&
          range.intersectsNode(node) &&
          hidden(node)
        ) {
          safe = false;
          break;
        }
      }
      if (safe) selected = selection.toString().trim().slice(0, 150_000);
    }
    if (!selected)
      return {
        error:
          "The selection includes hidden or unsupported content. Select just the visible advertisement text.",
      };
  }
  // An explicit selection is the user's chosen posting. Do not mix it with unrelated metadata.
  if (selected) chosen = undefined;
  if (postings.length > 1 && !chosen && !selected)
    return {
      error:
        "Several job postings were found. Open the individual vacancy or select its visible description before capturing.",
    };
  // A user selection supersedes ambiguous page layout. Otherwise use a narrowly scoped job region.
  const marked = Array.from(
    document.querySelectorAll(
      '[itemtype$="/JobPosting"] [itemprop="description"],[itemtype="JobPosting"] [itemprop="description"],[itemtype$="/JobPosting"],[itemtype="JobPosting"]',
    ),
  ).filter((el) => !el.closest(blocked));
  const regions = marked.filter(
    (el) => !marked.some((other) => other !== el && other.contains(el)),
  );
  const plausible = (text: string) => {
    const markers = [
      /\b(?:job title|job description|job reference)\b/i,
      /\b(?:employment type|working arrangement|salary)\b/i,
      /\b(?:responsibilities|qualifications|required skills)\b/i,
      /\b(?:apply for this job|apply now|hiring organization)\b/i,
    ];
    return markers.filter((marker) => marker.test(text)).length >= 2;
  };
  let text = selected;
  if (!text && regions.length === 1) text = visibleText(regions[0]!);
  if (!text && regions.length === 0) {
    const chosenTitle = chosen ? str(chosen.title)?.toLowerCase() : undefined;
    const relevant = (candidate: string) =>
      plausible(candidate) &&
      (!chosenTitle || candidate.toLowerCase().includes(chosenTitle));
    const articles = Array.from(document.querySelectorAll("article")).filter(
      (el) => !el.closest(blocked),
    );
    const candidates = articles.map(visibleText).filter(relevant);
    if (candidates.length === 1) text = candidates[0]!;
    else if (candidates.length > 1 && !chosen)
      return {
        error:
          "Several possible job descriptions were found. Select the intended advertisement text before capturing.",
      };
    else if (!articles.length) {
      const mains = Array.from(
        document.querySelectorAll('main,[role="main"]'),
      ).filter((el) => !el.closest(blocked));
      if (mains.length === 1) {
        const candidate = visibleText(mains[0]!);
        // A main region must have explicit job markers; never fall back to body.
        if (
          relevant(candidate) &&
          /\b(?:salary|job title|job description|job reference|employment type)\b/i.test(
            candidate,
          )
        )
          text = candidate;
      }
    }
  }
  if (!text && !chosen)
    return {
      error:
        "No supported job advertisement region was found. Select the relevant text on the page or paste it manually in the popup.",
    };
  let metadata;
  if (chosen) {
    const organisation = toObject(chosen.hiringOrganization),
      identifier = toObject(chosen.identifier);
    const salary = toObject(chosen.baseSalary),
      value = toObject(salary.value),
      experience = toObject(chosen.experienceRequirements);
    metadata = {
      "@type": "JobPosting",
      title: str(chosen.title),
      hiringOrganization:
        str(chosen.hiringOrganization) ??
        (str(organisation.name) ? { name: str(organisation.name) } : undefined),
      identifier:
        str(chosen.identifier) ??
        (str(identifier.value) ? { value: str(identifier.value) } : undefined),
      description: plainDescription(chosen.description),
      jobLocation: array(chosen.jobLocation)
        .slice(0, 30)
        .map((raw) => {
          const address = toObject(toObject(raw).address);
          const country = toObject(address.addressCountry);
          return {
            address: str(toObject(raw).address) ?? {
              addressLocality: str(address.addressLocality),
              addressRegion: str(address.addressRegion),
              addressCountry:
                str(address.addressCountry) ??
                (str(country.name) ? { name: str(country.name) } : undefined),
            },
          };
        }),
      jobLocationType: str(chosen.jobLocationType),
      employmentType: strings(chosen.employmentType),
      experienceRequirements:
        str(chosen.experienceRequirements) ??
        (scalar(experience.monthsOfExperience) !== undefined
          ? { monthsOfExperience: scalar(experience.monthsOfExperience) }
          : undefined),
      skills: strings(chosen.skills),
      desirableSkills: strings(chosen.desirableSkills),
      visaSponsorship: str(chosen.visaSponsorship),
      validThrough: str(chosen.validThrough),
      applicationSource: str(chosen.applicationSource),
      baseSalary: Object.keys(salary).length
        ? {
            currency: str(salary.currency),
            value: scalar(salary.value) ?? {
              minValue: scalar(value.minValue),
              maxValue: scalar(value.maxValue),
              value: scalar(value.value),
              unitText: str(value.unitText),
            },
          }
        : undefined,
    };
  }
  return {
    capture: {
      format: "CareerLensCapture",
      version: 1,
      capturedAt: new Date().toISOString(),
      url,
      title: document.title.trim().slice(0, 4000),
      text,
      metadata,
      method: chosen ? "structured" : selected ? "selection" : "visible",
    },
  };
}
