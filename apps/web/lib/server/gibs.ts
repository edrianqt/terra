/** Latest available date for a GIBS layer, from its DescribeDomains document (gaps respected). */
export function latestDate(domainsXml: string): string | null {
  const dom = domainsXml.match(/<Domain>([^<]+)<\/Domain>/)?.[1];
  if (!dom) return null;
  const last = dom.split(',').at(-1)!.split('/');
  return (last[1] ?? last[0]).slice(0, 10);
}
