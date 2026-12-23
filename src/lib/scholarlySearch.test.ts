import assert from 'node:assert/strict';
import test from 'node:test';
import { searchScholarlyLiterature } from './scholarlySearch.ts';

test('searchScholarlyLiterature parses and deduplicates references from Crossref, OpenAlex, and Europe PMC', async () => {
  const mockFetch: typeof fetch = async (input) => {
    const url = String(input);
    if (url.includes('api.crossref.org')) {
      return new Response(
        JSON.stringify({
          message: {
            items: [
              {
                DOI: '10.1016/j.solener.2023.01.001',
                title: ['Solar Irradiance Forecasting with Humidity Features'],
                author: [{ given: 'Alice', family: 'Smith' }, { given: 'Bob', family: 'Lee' }],
                'published-print': { 'date-parts': [[2023]] },
                'container-title': ['Solar Energy'],
                URL: 'https://doi.org/10.1016/j.solener.2023.01.001',
                abstract: '<jats:p>Empirical evaluation of relative humidity predictors.</jats:p>',
              },
            ],
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }
    if (url.includes('api.openalex.org')) {
      return new Response(
        JSON.stringify({
          results: [
            {
              // Same DOI as Crossref — must be deduplicated cleanly
              doi: 'https://doi.org/10.1016/j.solener.2023.01.001',
              title: 'Solar Irradiance Forecasting with Humidity Features',
              publication_year: 2023,
              authorships: [{ author: { display_name: 'Alice Smith' } }],
              primary_location: { source: { display_name: 'Solar Energy' } },
            },
            {
              doi: 'https://doi.org/10.1109/TSTE.2024.10002',
              title: 'Chronological Cross-Validation in Photovoltaic Power Prediction',
              publication_year: 2024,
              authorships: [{ author: { display_name: 'Carol Wu' } }],
              primary_location: { source: { display_name: 'IEEE Transactions on Sustainable Energy' } },
              abstract_inverted_index: { Strict: [0], chronological: [1], splits: [2], prevent: [3], leakage: [4] },
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }
    if (url.includes('ebi.ac.uk/europepmc')) {
      return new Response('Upstream error', { status: 503, statusText: 'Service Unavailable' });
    }
    return new Response('{}', { status: 404 });
  };

  const result = await searchScholarlyLiterature({
    title: 'Solar Irradiance Forecasting Benchmark',
    researchQuestion: 'Does ambient humidity improve short-horizon solar irradiance prediction?',
    domain: 'Renewable Energy',
    fetchFn: mockFetch,
  });

  assert.equal(result.papers.length, 2);
  assert.equal(result.papers[0].doi, '10.1016/j.solener.2023.01.001');
  assert.equal(result.papers[0].journal, 'Solar Energy');
  assert.equal(result.papers[0].year, '2023');
  assert.equal(result.papers[1].abstract, 'Strict chronological splits prevent leakage');
  assert.equal(result.errors.length, 1);
  assert.match(result.errors[0], /Europe PMC: HTTP 503/);
});
