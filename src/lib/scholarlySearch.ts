export interface ScholarlyReference {
  title: string;
  url: string;
  authors: string;
  year: string;
  journal: string;
  doi?: string;
  abstract?: string;
  repository: 'Crossref' | 'OpenAlex' | 'Europe PMC';
}

export interface ScholarlySearchResult {
  query: string;
  papers: ScholarlyReference[];
  repositoriesQueried: string[];
  errors: string[];
}

function cleanText(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw
    .replace(/<[^>]+>/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

function reconstructOpenAlexAbstract(inverted?: Record<string, number[]> | null): string {
  if (!inverted || typeof inverted !== 'object') return '';
  const words: Array<{ pos: number; word: string }> = [];
  for (const [word, positions] of Object.entries(inverted)) {
    if (!Array.isArray(positions)) continue;
    for (const pos of positions) {
      if (typeof pos === 'number' && Number.isFinite(pos)) {
        words.push({ pos, word });
      }
    }
  }
  if (words.length === 0) return '';
  words.sort((a, b) => a.pos - b.pos);
  return words
    .map((w) => w.word)
    .join(' ')
    .slice(0, 600);
}

function normalizeDoi(raw?: string): string | undefined {
  if (!raw || typeof raw !== 'string') return undefined;
  const trimmed = raw
    .trim()
    .replace(/^https?:\/\/(?:dx\.)?doi\.org\//i, '')
    .replace(/^doi:\s*/i, '');
  if (!trimmed || !trimmed.includes('/')) return undefined;
  return trimmed;
}

function buildSearchQuery(title: string, researchQuestion: string, domain: string): string {
  const stopWords = new Set([
    'the', 'and', 'for', 'with', 'that', 'this', 'from', 'into', 'does', 'what',
    'which', 'how', 'when', 'where', 'improve', 'predict', 'prediction', 'study',
    'analysis', 'research', 'using', 'based', 'effect', 'effects', 'between', 'under',
  ]);
  const combined = `${researchQuestion} ${title} ${domain}`
    .replace(/[^\w\s-]/g, ' ')
    .split(/\s+/)
    .map((w) => w.trim())
    .filter((w) => w.length > 2 && !stopWords.has(w.toLowerCase()));

  const unique: string[] = [];
  const seen = new Set<string>();
  for (const word of combined) {
    const lower = word.toLowerCase();
    if (!seen.has(lower)) {
      seen.add(lower);
      unique.push(word);
    }
    if (unique.length >= 10) break;
  }
  return unique.join(' ') || researchQuestion.slice(0, 120) || title.slice(0, 120);
}

async function fetchJsonWithTimeout(
  url: string,
  timeoutMs: number,
  signal?: AbortSignal,
  fetchFn: typeof fetch = fetch
): Promise<unknown> {
  const controller = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort(new Error(`Scholarly search timeout after ${timeoutMs}ms`));
  }, timeoutMs);

  const onExternalAbort = () => controller.abort(signal?.reason);
  if (signal) {
    if (signal.aborted) {
      clearTimeout(timer);
      throw new Error('Aborted');
    }
    signal.addEventListener('abort', onExternalAbort, { once: true });
  }

  try {
    const resp = await fetchFn(url, {
      method: 'GET',
      headers: {
        Accept: 'application/json',
        'User-Agent': 'ResearchX-AI/1.0 (mailto:research@researchx.local)',
      },
      signal: controller.signal,
    });
    if (!resp.ok) {
      throw new Error(`HTTP ${resp.status} ${resp.statusText}`);
    }
    return await resp.json();
  } catch (err) {
    if (timedOut) {
      throw new Error(`Timeout after ${timeoutMs}ms`);
    }
    throw err;
  } finally {
    clearTimeout(timer);
    if (signal) signal.removeEventListener('abort', onExternalAbort);
  }
}

async function queryCrossref(
  query: string,
  rows: number,
  timeoutMs: number,
  signal?: AbortSignal,
  fetchFn: typeof fetch = fetch
): Promise<ScholarlyReference[]> {
  const url = `https://api.crossref.org/works?query=${encodeURIComponent(query)}&rows=${rows}&select=DOI,title,author,published-print,published-online,created,container-title,URL,abstract`;
  const data = (await fetchJsonWithTimeout(url, timeoutMs, signal, fetchFn)) as {
    message?: { items?: Array<Record<string, unknown>> };
  };
  const items = Array.isArray(data?.message?.items) ? data.message.items : [];
  const results: ScholarlyReference[] = [];

  for (const item of items) {
    const titleArr = Array.isArray(item.title) ? item.title : [];
    const title = cleanText(titleArr[0]);
    if (!title) continue;

    const doi = normalizeDoi(typeof item.DOI === 'string' ? item.DOI : undefined);
    const rawUrl = typeof item.URL === 'string' && /^https?:\/\//i.test(item.URL) ? item.URL : '';
    const urlOut = doi ? `https://doi.org/${doi}` : rawUrl;
    if (!urlOut) continue;

    const authorList = Array.isArray(item.author) ? item.author : [];
    const authors = authorList
      .slice(0, 6)
      .map((a) => {
        if (!a || typeof a !== 'object') return '';
        const rec = a as { given?: string; family?: string; name?: string };
        if (rec.family && rec.given) return `${rec.given} ${rec.family}`.trim();
        return cleanText(rec.family || rec.name || '');
      })
      .filter(Boolean)
      .join(', ');

    const pubPrint = item['published-print'] as { 'date-parts'?: number[][] } | undefined;
    const pubOnline = item['published-online'] as { 'date-parts'?: number[][] } | undefined;
    const created = item.created as { 'date-parts'?: number[][] } | undefined;
    const yearNum =
      pubPrint?.['date-parts']?.[0]?.[0] ||
      pubOnline?.['date-parts']?.[0]?.[0] ||
      created?.['date-parts']?.[0]?.[0];

    const containerArr = Array.isArray(item['container-title']) ? item['container-title'] : [];
    const journal = cleanText(containerArr[0]) || 'Crossref Indexed Publication';
    const abstract = cleanText(item.abstract).slice(0, 500);

    results.push({
      title: title.slice(0, 240),
      url: urlOut,
      authors: authors || 'Authors indexed in Crossref',
      year: yearNum ? String(yearNum) : 'n.d.',
      journal: journal.slice(0, 160),
      doi,
      abstract: abstract || undefined,
      repository: 'Crossref',
    });
  }

  return results;
}

async function queryOpenAlex(
  query: string,
  rows: number,
  timeoutMs: number,
  signal?: AbortSignal,
  fetchFn: typeof fetch = fetch
): Promise<ScholarlyReference[]> {
  const url = `https://api.openalex.org/works?search=${encodeURIComponent(query)}&per-page=${rows}`;
  const data = (await fetchJsonWithTimeout(url, timeoutMs, signal, fetchFn)) as {
    results?: Array<Record<string, unknown>>;
  };
  const items = Array.isArray(data?.results) ? data.results : [];
  const results: ScholarlyReference[] = [];

  for (const item of items) {
    const title = cleanText(item.title || item.display_name);
    if (!title) continue;

    const doi = normalizeDoi(typeof item.doi === 'string' ? item.doi : undefined);
    const primaryLoc = item.primary_location as
      | { landing_page_url?: string; pdf_url?: string; source?: { display_name?: string } }
      | undefined;
    const fallbackUrl =
      (typeof primaryLoc?.landing_page_url === 'string' && /^https?:\/\//i.test(primaryLoc.landing_page_url)
        ? primaryLoc.landing_page_url
        : '') ||
      (typeof primaryLoc?.pdf_url === 'string' && /^https?:\/\//i.test(primaryLoc.pdf_url)
        ? primaryLoc.pdf_url
        : '') ||
      (typeof item.id === 'string' && /^https?:\/\//i.test(item.id) ? item.id : '');

    const urlOut = doi ? `https://doi.org/${doi}` : fallbackUrl;
    if (!urlOut) continue;

    const authorships = Array.isArray(item.authorships) ? item.authorships : [];
    const authors = authorships
      .slice(0, 6)
      .map((a) => cleanText((a as { author?: { display_name?: string } })?.author?.display_name))
      .filter(Boolean)
      .join(', ');

    const year = typeof item.publication_year === 'number' ? String(item.publication_year) : 'n.d.';
    const journal =
      cleanText(primaryLoc?.source?.display_name) || 'OpenAlex Indexed Publication';
    const abstract = reconstructOpenAlexAbstract(
      item.abstract_inverted_index as Record<string, number[]> | undefined
    );

    results.push({
      title: title.slice(0, 240),
      url: urlOut,
      authors: authors || 'Authors indexed in OpenAlex',
      year,
      journal: journal.slice(0, 160),
      doi,
      abstract: abstract || undefined,
      repository: 'OpenAlex',
    });
  }

  return results;
}

async function queryEuropePmc(
  query: string,
  rows: number,
  timeoutMs: number,
  signal?: AbortSignal,
  fetchFn: typeof fetch = fetch
): Promise<ScholarlyReference[]> {
  const url = `https://www.ebi.ac.uk/europepmc/webservices/rest/search?query=${encodeURIComponent(query)}&format=json&resultType=core&pageSize=${rows}`;
  const data = (await fetchJsonWithTimeout(url, timeoutMs, signal, fetchFn)) as {
    resultList?: { result?: Array<Record<string, unknown>> };
  };
  const items = Array.isArray(data?.resultList?.result) ? data.resultList.result : [];
  const results: ScholarlyReference[] = [];

  for (const item of items) {
    const title = cleanText(item.title);
    if (!title) continue;

    const doi = normalizeDoi(typeof item.doi === 'string' ? item.doi : undefined);
    const pmid = typeof item.pmid === 'string' ? item.pmid.trim() : '';
    const pmcid = typeof item.pmcid === 'string' ? item.pmcid.trim() : '';
    const urlOut = doi
      ? `https://doi.org/${doi}`
      : pmcid
        ? `https://europepmc.org/article/PMC/${pmcid.replace(/^PMC/i, '')}`
        : pmid
          ? `https://europepmc.org/article/MED/${pmid}`
          : '';
    if (!urlOut) continue;

    const authors = cleanText(item.authorString) || 'Authors indexed in Europe PMC';
    const year = cleanText(item.pubYear) || 'n.d.';
    const journal =
      cleanText(item.journalTitle) ||
      cleanText((item.journalInfo as { journal?: { title?: string } } | undefined)?.journal?.title) ||
      'Europe PMC Indexed Publication';
    const abstract = cleanText(item.abstractText).slice(0, 500);

    results.push({
      title: title.slice(0, 240),
      url: urlOut,
      authors: authors.slice(0, 200),
      year,
      journal: journal.slice(0, 160),
      doi,
      abstract: abstract || undefined,
      repository: 'Europe PMC',
    });
  }

  return results;
}

export async function searchScholarlyLiterature(options: {
  title: string;
  researchQuestion: string;
  domain?: string;
  limit?: number;
  timeoutMs?: number;
  signal?: AbortSignal;
  fetchFn?: typeof fetch;
}): Promise<ScholarlySearchResult> {
  const query = buildSearchQuery(options.title, options.researchQuestion, options.domain ?? '');
  const perSource = Math.max(3, Math.min(8, options.limit ?? 5));
  const timeoutMs = Math.max(2500, Math.min(15_000, options.timeoutMs ?? 8000));
  const fetchFn = options.fetchFn ?? fetch;

  const repositories: Array<{
    name: string;
    run: () => Promise<ScholarlyReference[]>;
  }> = [
    { name: 'Crossref', run: () => queryCrossref(query, perSource, timeoutMs, options.signal, fetchFn) },
    { name: 'OpenAlex', run: () => queryOpenAlex(query, perSource, timeoutMs, options.signal, fetchFn) },
    { name: 'Europe PMC', run: () => queryEuropePmc(query, perSource, timeoutMs, options.signal, fetchFn) },
  ];

  const settled = await Promise.allSettled(repositories.map((r) => r.run()));
  const rawPapers: ScholarlyReference[] = [];
  const errors: string[] = [];

  settled.forEach((res, idx) => {
    const repoName = repositories[idx].name;
    if (res.status === 'fulfilled') {
      rawPapers.push(...res.value);
    } else {
      const msg = res.reason instanceof Error ? res.reason.message : String(res.reason);
      errors.push(`${repoName}: ${msg}`);
    }
  });

  // Deduplicate by DOI first, then normalized title
  const deduped: ScholarlyReference[] = [];
  const seenDois = new Set<string>();
  const seenTitles = new Set<string>();

  for (const paper of rawPapers) {
    const normTitle = paper.title.toLowerCase().replace(/[^a-z0-9]/g, '');
    if (!normTitle) continue;
    if (paper.doi && seenDois.has(paper.doi.toLowerCase())) continue;
    if (seenTitles.has(normTitle)) continue;
    if (paper.doi) seenDois.add(paper.doi.toLowerCase());
    seenTitles.add(normTitle);
    deduped.push(paper);
    if (deduped.length >= 10) break;
  }

  return {
    query,
    papers: deduped,
    repositoriesQueried: repositories.map((r) => r.name),
    errors,
  };
}
