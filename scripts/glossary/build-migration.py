#!/usr/bin/env python3
"""Writes migrations/0042_glossary.sql from scripts/glossary/terms.json and tags.json.

The glossary is edited in the admin console (Content > Glossary) once the migration has run; these JSON files are only
the starting content (reviewed Dec 17 2026). Re-running this after the migration is live changes nothing on the site.
Usage: python3 scripts/glossary/build-migration.py
"""
import json, os

here = os.path.dirname(os.path.abspath(__file__))
root = os.path.dirname(os.path.dirname(here))
terms = json.load(open(os.path.join(here, 'terms.json')))
tags = json.load(open(os.path.join(here, 'tags.json')))
q = lambda s: "'" + str(s).replace("'", "''") + "'"

out = ["""-- Editable glossary (jp, Dec 17 2026): Admin Console > Content > Glossary adds, edits, hides and deletes terms and
-- topic tags; the members-only Glossary page reads /api/content/glossary. Worker: worker/glossary.mjs.
-- Starting content: scripts/glossary/terms.json + tags.json (built by scripts/glossary/build-migration.py).
--  * glossary_tags: topic tags families filter by. key is stable (used in links like ?tag=meet-day); name and order can change.
--  * glossary_terms: one row per term. slug is the #anchor other pages link to, so it does not change when the term is renamed.
--    aka = other names, one per line (searchable, shown as "Also called"). body = short rich text: **bold**, *italic*,
--    [text](https://… or /path or #slug). url/url_label = an optional "learn more" link. tags = comma-separated tag keys.
--    related = comma-separated slugs shown as "See also".

CREATE TABLE glossary_tags (
  key TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  sort INTEGER NOT NULL DEFAULT 100,
  updated_by TEXT,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE glossary_terms (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  slug TEXT NOT NULL UNIQUE,
  term TEXT NOT NULL,
  aka TEXT NOT NULL DEFAULT '',
  body TEXT NOT NULL DEFAULT '',
  url TEXT NOT NULL DEFAULT '',
  url_label TEXT NOT NULL DEFAULT '',
  tags TEXT NOT NULL DEFAULT '',
  related TEXT NOT NULL DEFAULT '',
  hidden INTEGER NOT NULL DEFAULT 0,
  created_by TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_by TEXT,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
"""]
out.append('INSERT INTO glossary_tags (key, name, description, sort) VALUES\n' +
           ',\n'.join(f"  ({q(t['key'])}, {q(t['name'])}, {q(t['description'])}, {t['sort']})" for t in tags) + ';\n')
for i in range(0, len(terms), 40):
    chunk = terms[i:i + 40]
    out.append('INSERT INTO glossary_terms (slug, term, aka, body, url, url_label, tags, related, created_by, updated_by) VALUES\n' +
               ',\n'.join(f"  ({q(t['slug'])}, {q(t['term'])}, {q(chr(10).join(t['aka']))}, {q(t['body'])}, {q(t['url'])}, {q(t['url_label'])}, "
                          f"{q(','.join(t['tags']))}, {q(','.join(t['related']))}, 'seed', 'seed')" for t in chunk) + ';\n')
open(os.path.join(root, 'migrations', '0042_glossary.sql'), 'w').write('\n'.join(out))
print(len(terms), 'terms,', len(tags), 'tags')
