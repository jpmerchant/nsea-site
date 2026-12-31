#!/usr/bin/env python3
"""Writes migrations/0048_glossary_usas.sql: match the glossary to the Official Glossary of the
2026 USA Swimming Rules and Regulations (jp, Dec 31 2026).

usas-2026.json holds the rulebook's entries as published. A term we already had now opens with USA Swimming's
definition, followed by our own plain-words note where it adds something. The rest are added.
Usage: python3 scripts/glossary/build-usas.py
"""
import json, os, re

here = os.path.dirname(os.path.abspath(__file__))
usas = {e['t']: e['d'] for e in json.load(open(os.path.join(here, 'usas-2026.json')))}
URL = 'https://www.usaswimming.org/docs/default-source/governance/governance-lsc-website/rules_policies/rulebooks/2026-rulebook.pdf'
LABEL = 'USA Swimming Rulebook'


def cap(s):
    return s[0].upper() + s[1:]


def text(name):
    """A rulebook definition as glossary body text (bullets become a list block)."""
    head, items = [], []
    for line in usas[name].split('\n'):
        line = line.strip()
        if line[:1] == '•':
            items.append('- ' + line[1:].strip())
        elif line[:1] == 'º':  # a sub-bullet joins the bullet above it
            items[-1] += ('' if items[-1].endswith(':') else ',') + ' ' + line[1:].strip()
        elif re.match(r'^(LONG COURSE|SHORT COURSE|DECK-SEED|PRE-SEED) —', line):
            k, v = line.split(' — ', 1)
            items.append(f'- {k.title()}: {v}')
        elif line:
            head.append(line)
    out = []
    if head:
        out.append(cap(' '.join(head)))
    if items:
        out.append('\n'.join(items))
    return '\n\n'.join(out)


def sub(name, start):
    """One sub-entry of COURSE or SEED."""
    for line in usas[name].split('\n'):
        if line.startswith(start + ' — '):
            return cap(line.split(' — ', 1)[1])
    raise KeyError(start)


# slug: (rulebook entry or (entry, sub-entry), our note, new term name or None, extra "also called")
UPDATE = {
    'add-up-or-aggregate-time': ('AGGREGATE TIME', 'It has to be a time that can be proven.', None, ['Aggregate Time']),
    'approved-meet': ('APPROVAL', 'An approved meet is one with this permit. Non-members might be, for example, YMCA or high school swimmers.', None, ['Approval']),
    'closed-competition': ('CLOSED COMPETITION', '', None, []),
    'club': ('CLUB', 'NSEA Swim is a USA Swimming club in North Carolina Swimming.', None, []),
    'course': ('COURSE', 'Meets are swum in short course yards (SCY), short course meters (SCM) or long course meters (LCM). Times are kept separately for each.', None, []),
    'long-course': (('COURSE', 'LONG COURSE'), 'The long course season runs in late spring and summer. Times are kept separately from short course.', None, []),
    'short-course': (('COURSE', 'SHORT COURSE'), 'In the U.S. the main season, September to March, is short course yards.', None, []),
    'draw': ('DRAW', 'For example, to order swimmers with the same time.', None, []),
    'dual-meet': ('DUAL COMPETITION', '', None, ['Dual Competition']),
    'event': ('EVENT', 'For example, Girls 11–12 100 Back.', None, []),
    'finals': ('FINALS', 'See [A Final](#a-final), [B Final](#b-final) and [Timed Finals](#timed-finals).', None, []),
    'intersquad-meet': ('INTRA-SQUAD MEET', 'NSEA’s Polar Plunge is one.', 'Intra-Squad Meet', ['Intersquad meet', 'Intrasquad meet']),
    'lane-lines': ('LANE DIVIDER', 'Lane lines also calm the waves.', None, ['Lane Divider']),
    'length': ('LENGTH', 'In everyday use, one trip from one end of the pool to the other.', None, []),
    'lsc': ('LSC (LOCAL SWIMMING COMMITTEE)', 'NSEA belongs to North Carolina Swimming (NCS).', 'LSC (Local Swimming Committee)', ['Local Swim Committee']),
    'meet-announcement': ('MEET ANNOUNCEMENT', 'It lists entry times, fees, warm-ups, scratch rules and fines, and is the final word on that meet’s rules.', None, []),
    'referee': ('MEET REFEREE (POOL COMPETITION)', 'The Meet Referee heads all the officials and rules decisions on deck (the "wet side").', 'Meet Referee', ['Referee']),
    'non-conforming-time': ('NON-CONFORMING TIME', 'For example, a yards time used to enter a meters meet. Some meets accept them, some don’t.', None, []),
    'observed-swim': ('OBSERVED SWIM', 'This is how a swim at a non-USA Swimming meet, such as high school, can count as a USA Swimming time.', None, []),
    'ot': ('OFFICIAL TIME', 'Times are kept to one hundredth of a second (.01).', 'Official Time', ['OT']),
    'open-competition': ('OPEN COMPETITION', '', None, []),
    'practice': ('PRACTICE', 'At NSEA, each swimmer trains with their group. See NSEA’s [Practice Schedule](/programs/schedule/).', None, []),
    'prelims': ('PRELIMINARY HEATS OR PRELIMINARIES', 'Prelims are usually in the morning, with finals in the evening.', None, ['Preliminary Heats', 'Preliminaries']),
    'heats': ('HEATS', 'Places come from times across all heats, not from finishing order in one heat.', None, []),
    'relays': ('RELAY', 'In a medley relay the order is backstroke, breaststroke, butterfly, freestyle; in a freestyle relay all four swim free. Common distances are 200 and 400 (and 800 free). Some meets also have mixed relays (2 boys, 2 girls).', None, []),
    'leg': ('RELAY LEG', 'Also used for one stroke of an IM.', None, ['Relay Leg']),
    'sanction': ('SANCTION', 'In North Carolina the LSC is NC Swimming.', None, []),
    'sanctioned-meet': ('SANCTION', 'A sanctioned meet is one with this permit.', None, []),
    'scratch': ('SCRATCH (from an event)', 'Each meet sets scratch deadlines; a swimmer who misses a race without scratching can be barred from later events or fined. At NSEA, tell your coach first. See NSEA’s [Prelims & Finals Guide](/meets/prelims-finals/).', None, []),
    'seed': ('SEED', 'The seed time (entry time) is the time a swimmer is entered with.', None, []),
    'seeding': ('SEED', 'See [Deck Seeding](#deck-seeding) and [Pre-seeded](#pre-seeded).', None, []),
    'deck-seeding': (('SEED', 'DECK-SEED'), '', None, ['Deck-seed']),
    'pre-seeded': (('SEED', 'PRE-SEED'), 'The heat sheet shows heats and lanes in advance.', None, ['Pre-seed']),
    'session': ('SESSION', 'For example, Saturday morning. Each session has its own warm-up and events. NSEA families opt in or out of each session.', None, []),
    'time-standard': ('TIME STANDARD', 'Also called a cut. See NSEA’s [Time Standards](/times/standards/).', None, []),
    'time-trial': ('TIME TRIAL', '', None, []),
    'timed-finals': ('TIMED FINAL HEATS OR TIMED FINALS', 'Most meets for younger swimmers are timed finals.', None, ['Timed Final Heats']),
    'unattached': ('UNATTACHED', 'Shown as UN in results, for example while waiting out a transfer.', None, []),
    'usa-swimming': ('USA SWIMMING', 'It is the national governing body for swimming in the United States, based in Colorado Springs. Every NSEA swimmer is a member.', None, []),
}

# rulebook entry: (term, slug, topics, also called, our note)
RB, OW, RU, OR, MD = 'rulebook', 'open-water', 'rules', 'orgs', 'meet-day'
NEW = {
    '10-YEAR ATHLETE': ('10-Year Athlete', '10-year-athlete', RB, [], ''),
    '10-YEAR+ ATHLETE': ('10-Year+ Athlete', '10-year-plus-athlete', RB, [], ''),
    '2-YEAR ATHLETE': ('2-Year Athlete', '2-year-athlete', RB, [], ''),
    'ABANDONMENT': ('Abandonment', 'abandonment', OW, [], ''),
    'ACTIVELY ENGAGED ATHLETE REPRESENTATIVE': ('Actively Engaged Athlete Representative', 'actively-engaged-athlete-representative', RB, [], ''),
    'ADMINISTRATIVE REFEREE': ('Administrative Referee', 'administrative-referee', 'officials', [], ''),
    'ALTERNATING KICK': ('Alternating Kick', 'alternating-kick', RU, ['Flutter kick'], ''),
    'AMATEUR SPORTS ACT': ('Amateur Sports Act', 'amateur-sports-act', RB, ['Ted Stevens Olympic and Amateur Sports Act'], ''),
    'APPRECIABLE': ('Appreciable', 'appreciable', RB, [], ''),
    'ARM': ('Arm', 'arm', RB, [], ''),
    'ATTACHED': ('Attached', 'attached', OR + ',' + RB, [], 'The opposite of [Unattached](#unattached).'),
    'BOARD OF DIRECTORS': ('Board of Directors', 'board-of-directors', RB, [], ''),
    'BODY': ('Body', 'body', RU + ',' + RB, [], ''),
    'COMPETITION CATEGORY': ('Competition Category', 'competition-category', RB, [], ''),
    'CONFORMING TIME': ('Conforming Time', 'conforming-time', 'times', [], ''),
    'DECK CHANGE': ('Deck Change', 'deck-change', MD + ',' + RU, ['Deck changing'], 'Don’t do it: use a locker room or changing room.'),
    'DECK REFEREE': ('Deck Referee', 'deck-referee', 'officials', [], ''),
    'DELEGATION EVENT': ('Delegation Event', 'delegation-event', RB, [], ''),
    'DISABILITY': ('Disability', 'disability', RB, [], ''),
    'END OF COURSE': ('End of Course', 'end-of-course', RU, [], ''),
    'ESCORT CRAFT': ('Escort Craft', 'escort-craft', OW, [], ''),
    'ESCORTED SWIM': ('Escorted Swim', 'escorted-swim', OW, [], ''),
    'EX-OFFICIO': ('Ex-Officio', 'ex-officio', RB, [], ''),
    'FEED POLE': ('Feed Pole', 'feed-pole', OW, [], ''),
    'FINISH': ('Finish', 'finish', RU, [], ''),
    'FINISH POINT': ('Finish Point', 'finish-point', OW, [], ''),
    'FIRST DAY OF MEET': ('First Day of Meet', 'first-day-of-meet', RB + ',' + MD, [], 'It can set a swimmer’s age for the whole meet. See [Age Group](#age-group).'),
    'FOREIGN SWIMMER': ('Foreign Swimmer', 'foreign-swimmer', RB, [], ''),
    'FORWARD START': ('Forward Start', 'forward-start', RU, [], ''),
    'FOUL': ('Foul', 'foul', RU, [], ''),
    'HEADQUARTERS': ('Headquarters', 'headquarters', RB, [], ''),
    'HORIZONTAL': ('Horizontal', 'horizontal', RB, [], ''),
    'INITIAL DISTANCE': ('Initial Distance', 'initial-distance', 'times', [], 'For example, the first 50 of a 100.'),
    'INTERNATIONAL COMPETITION': ('International Competition', 'international-competition', RB, [], ''),
    'LEAD BOAT': ('Lead Boat', 'lead-boat', OW, [], ''),
    'MANUAL START': ('Manual Start', 'manual-start', 'officials', [], ''),
    'MAY': ('May', 'may', RB, [], ''),
    'MEET COMMITTEE': ('Meet Committee', 'meet-committee', 'officials,' + MD, [], ''),
    'MEET REFEREE (OPEN WATER (OW) COMPETITION)': ('Meet Referee (Open Water)', 'open-water-referee', OW + ',officials', [], ''),
    'MIXED CLASSIFICATION': ('Mixed Classification', 'mixed-classification', 'meet-types', [], ''),
    'NATIONAL AGE GROUP (NAG) RECOGNITION TIME': ('National Age Group (NAG) Recognition Time', 'nag-recognition-time', 'times', ['NAG time'], ''),
    'NOTICE': ('Notice', 'notice', RB, [], ''),
    'OFFICIAL TIME': None,
    'ON THE BACK': ('On the Back', 'on-the-back', RU, [], ''),
    'ON THE BREAST': ('On the Breast', 'on-the-breast', RU, [], ''),
    'OPEN EVENT': ('Open Event', 'open-event', 'meet-types', [], ''),
    'OPEN WATER SWIMMING': ('Open Water Swimming', 'open-water-swimming', OW, [], ''),
    'OPERATING POLICY MANUAL': ('Operating Policy Manual', 'operating-policy-manual', RB, [], ''),
    'OUTREACH MEMBERSHIP': ('Outreach Membership', 'outreach-membership', OR, ['Outreach'], ''),
    'PACING': ('Pacing', 'pacing', OW, [], 'This is the open water rule meaning. For how a swimmer spreads effort over a race, see [Split](#split).'),
    'PADDLER': ('Paddler', 'paddler', OW, [], ''),
    'PERSONAL ASSISTANT': ('Personal Assistant', 'personal-assistant', RB, [], ''),
    'PLACE JUDGE': ('Place Judge', 'place-judge', 'officials', [], ''),
    'PRESIDENT/CEO': ('President/CEO', 'president-ceo', RB, [], ''),
    'PROGRAM': ('Program', 'program', MD, [], ''),
    'PROPULSIVE': ('Propulsive', 'propulsive', RB, [], ''),
    'REINSTATEMENT': ('Reinstatement', 'reinstatement', RB, [], ''),
    'SCISSOR KICK': ('Scissor Kick', 'scissor-kick', RU, [], 'It is not allowed in breaststroke or butterfly.'),
    'SEASONAL ATHLETE MEMBERSHIP': ('Seasonal Athlete Membership', 'seasonal-athlete-membership', OR, [], ''),
    'SEASONAL CLUB': ('Seasonal Club', 'seasonal-club', OR, [], ''),
    'SEMI-INDEPENDENT': ('Semi-Independent', 'semi-independent', RB, [], ''),
    'SHALL': ('Shall', 'shall', RB, [], ''),
    'SHOULD': ('Should', 'should', RB, [], ''),
    'SIMULTANEOUSLY': ('Simultaneously', 'simultaneously', RU, [], 'For example, the two-hand touch in breaststroke and butterfly.'),
    'SLIPSTREAMING': ('Slipstreaming', 'slipstreaming', OW, [], ''),
    'SPORTS CITIZEN': ('Sports Citizen', 'sports-citizen', RB, [], ''),
    'SPORTS ORGANIZATION': ('Sports Organization', 'sports-organization', RB, [], ''),
    'SUPPORT PERSONNEL': ('Support Personnel', 'support-personnel', OW, [], ''),
    'SUSPENSION': ('Suspension', 'suspension', RB, [], ''),
    'SWIMS (SWIMMING WEB-BASED INTERACTIVE MEMBERSHIP SYSTEM)': ('SWIMS', 'swims', OR + ',times', ['Swimming Web-based Interactive Membership System'], ''),
    'TAPPER': ('Tapper', 'tapper', RU, [], ''),
    'TEXTILE MATERIALS': ('Textile Materials', 'textile-materials', 'gear,' + RB, [], ''),
    'TOUCH': ('Touch', 'touch', RU, [], ''),
    'TRYOUT': ('Tryout', 'tryout', OR, [], ''),
    'TURN': ('Turn', 'turn', RU, [], ''),
    'UNESCORTED SWIM': ('Unescorted Swim', 'unescorted-swim', OW, [], ''),
    'VENUE': ('Venue', 'venue', MD + ',' + RB, [], ''),
    'VERTICAL': ('Vertical', 'vertical', RB, [], ''),
    'VIRTUAL MEET': ('Virtual Meet', 'virtual-meet', 'meet-types', [], ''),
    'WALL': ('Wall', 'wall', RU, [], ''),
    'WARNING SIGNAL': ('Warning Signal', 'warning-signal', RU, [], ''),
    'WAVE': ('Wave', 'wave', OW, [], ''),
    'WEBSITE': ('Website', 'website', RB, [], ''),
    'WETSUIT': ('Wetsuit', 'wetsuit', 'gear', [], ''),
}
NEW = {k: v for k, v in NEW.items() if v}


def q(s):
    return "'" + s.replace("'", "''") + "'"


def body(src, note):
    d = sub(*src) if isinstance(src, tuple) else text(src)
    return d + ('\n\n' + note if note else '')


used = {s[0] if isinstance(s, tuple) else s for s, *_ in UPDATE.values()} | set(NEW)
assert used == set(usas), (set(usas) - used, used - set(usas))

old = {t['slug']: t for t in json.load(open(os.path.join(here, 'terms.json')))}
assert not {v[1] for v in NEW.values()} & set(old), 'slug already used'
out = [
    '-- Glossary: match the 2026 USA Swimming Rulebook\'s Official Glossary (jp, Dec 31 2026).',
    '-- Written by scripts/glossary/build-usas.py. Terms we had now open with USA Swimming\'s definition; the rest are added.',
    "INSERT OR IGNORE INTO glossary_tags (key, name, description, sort) VALUES ('open-water', 'Open water', 'Swimming in lakes, rivers and oceans.', 120), "
    "('rulebook', 'Rulebook & governance', 'Formal words from the USA Swimming rulebook.', 130);",
]
for slug, (src, note, term, aka) in UPDATE.items():
    have = [a for a in old.get(slug, {}).get('aka', [])]
    if term:
        have += [old[slug]['term']]
    name = term or old[slug]['term']
    akas = []
    for a in have + aka:
        if a.lower() != name.lower() and a.lower() not in [x.lower() for x in akas]:
            akas.append(a)
    sets = [f'body = {q(body(src, note))}']
    if term:
        sets.append(f'term = {q(term)}')
    if aka or term:
        sets.append(f"aka = {q(chr(10).join(akas))}")
    sets += ["updated_by = 'usas-2026'", "updated_at = datetime('now')"]
    out.append(f"UPDATE glossary_terms SET {', '.join(sets)} WHERE slug = {q(slug)};")
rows = [f"({q(slug)}, {q(term)}, {q(chr(10).join(aka))}, {q(body(entry, note))}, {q(topics)})"
        for entry, (term, slug, topics, aka, note) in NEW.items()]
out.append('INSERT OR IGNORE INTO glossary_terms (slug, term, aka, body, tags) VALUES\n' + ',\n'.join(rows) + ';')
out.append(f"UPDATE glossary_terms SET created_by = 'usas-2026' WHERE slug IN ({', '.join(q(v[1]) for v in NEW.values())}) AND created_by IS NULL;")
# A "learn more" link to the rulebook on every entry that has no link of its own.
out.append(f"UPDATE glossary_terms SET url = {q(URL)}, url_label = {q(LABEL)} WHERE (updated_by = 'usas-2026' OR created_by = 'usas-2026') AND COALESCE(url, '') = '';")
sql = '\n'.join(out) + '\n'
open(os.path.join(here, '..', '..', 'migrations', '0048_glossary_usas.sql'), 'w').write(sql)
print(len(UPDATE), 'updated,', len(NEW), 'added,', len(sql), 'bytes')
