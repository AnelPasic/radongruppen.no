import type { APIRoute } from 'astro';
import { pages } from '../lib/load-site';
import { publicPath } from '../page-builder';

export const GET: APIRoute = ({ site }) => {
  const entries = pages
    .filter(page => !['404', 'handlekurv', 'bestilling/ferdig'].includes(page.slug))
    .map(page => `  <url><loc>${new URL(publicPath(page.slug), site).href}</loc></url>`);
  const xml = ['<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">', ...entries, '</urlset>'].join('\n');
  return new Response(xml, { headers: { 'Content-Type': 'application/xml; charset=utf-8' } });
};
