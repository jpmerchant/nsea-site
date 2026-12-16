-- Meet Day relatives link (JP, Dec 16 2026). A family shares Meet Day with grandparents and friends who aren't in their
-- family account: My Family › Share Meet Day hands out a second, view-only link for the same roster family.
--  * guest = 1: sees the family's swims, meet info and alerts, but can't change what the family follows, teammates,
--    sharing or the day wrap-up, and can't send feedback. Resetting it (My Family › Share Meet Day › Reset link) never
--    touches the family's own link, so their Home Screen app keeps working.
ALTER TABLE meetday_family_link ADD COLUMN guest INTEGER NOT NULL DEFAULT 0;
