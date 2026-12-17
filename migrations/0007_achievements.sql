-- Shared achievement catalogue with strictly separated standalone and Vatar identities.
CREATE TABLE IF NOT EXISTS achievements (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  node_id TEXT NOT NULL UNIQUE,
  description TEXT,
  image TEXT,
  image_alt TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE IF NOT EXISTS vatar_players (
  player_id TEXT PRIMARY KEY,
  display_name TEXT,
  avatar_url TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  last_seen_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE IF NOT EXISTS achievement_unlocks (
  id TEXT PRIMARY KEY,
  reader_id TEXT REFERENCES readers(id) ON DELETE CASCADE,
  vatar_player_id TEXT REFERENCES vatar_players(player_id) ON DELETE CASCADE,
  achievement_id TEXT NOT NULL REFERENCES achievements(id) ON DELETE RESTRICT,
  unlocked_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  CHECK ((reader_id IS NOT NULL AND vatar_player_id IS NULL) OR
         (reader_id IS NULL AND vatar_player_id IS NOT NULL))
);

CREATE UNIQUE INDEX IF NOT EXISTS achievement_unlocks_reader_unique
  ON achievement_unlocks(reader_id, achievement_id) WHERE reader_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS achievement_unlocks_vatar_unique
  ON achievement_unlocks(vatar_player_id, achievement_id) WHERE vatar_player_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS achievement_unlocks_reader_date
  ON achievement_unlocks(reader_id, unlocked_at);
CREATE INDEX IF NOT EXISTS achievement_unlocks_vatar_date
  ON achievement_unlocks(vatar_player_id, unlocked_at);

INSERT OR IGNORE INTO achievements (id, name, node_id, description, image, image_alt) VALUES ('fastest-fingers', 'FASTEST FINGERS', 'page-21', '<em>You managed to die before even leaving the airport grounds. Maybe research isn''t everything. Olodo.</em>', '/media/achievement/fastest-fingers.jpeg', 'Hand pressing a red button beside a broken countdown stopwatch and a glowing skull.');
INSERT OR IGNORE INTO achievements (id, name, node_id, description, image, image_alt) VALUES ('curiosity-killed-the-cat', 'CURIOSITY KILLED THE CAT', 'page-25', '', '/media/achievement/curiosity-killed-the-cat.jpeg', 'A hand reaching toward a revolver on a table as police lights flash in the background.');
INSERT OR IGNORE INTO achievements (id, name, node_id, description, image, image_alt) VALUES ('burner-account', 'BURNER ACCOUNT', 'page-35', '<em>You successfully went undercover by leaning into the danger. Now, let''s see if you can get out.</em>', '/media/achievement/burner-account.jpeg', 'A sheep disguised in a wolf''s coat among wolves gathered around a table.');
INSERT OR IGNORE INTO achievements (id, name, node_id, description, image, image_alt) VALUES ('cultural-explorer', 'CULTURAL EXPLORER', 'page-36', '<em>You prioritized human connection over protocol and learned that in Lagos, everything—even comfort—has a price. Alagbere oshi. GTF up and do your work.</em>', '/media/achievement/cultural-explorer.jpeg', 'A lipstick kiss mark on a hotel mirror overlooking a city at night.');
INSERT OR IGNORE INTO achievements (id, name, node_id, description, image, image_alt) VALUES ('the-return-ticket', 'THE RETURN TICKET', 'page-51', '<em>You took the easy way out. The Agency likes their operatives like Lagos likes its suya: tough enough to handle the fire.</em>', '/media/achievement/the-return-ticket.jpeg', 'A document stamped with a large red F on a desk.');
INSERT OR IGNORE INTO achievements (id, name, node_id, description, image, image_alt) VALUES ('the-kingmaker', 'THE KINGMAKER', 'page-70', '<em>You didn''t just survive the Agency; you bankrolled their replacement. By choosing to fund the resistance, you have ensured that the Nation will burn for years to come—but this time, it will burn on your terms. Whose body will burn?? You’ll just have to find out.</em>', '/media/achievement/the-kingmaker.jpeg', 'Two politicians arguing at podiums beneath a hand controlling puppet strings.');
INSERT OR IGNORE INTO achievements (id, name, node_id, description, image, image_alt) VALUES ('the-anarchist', 'THE ANARCHIST', 'page-87', '<em>You chose the fire. By destroying the Sundown funds, you’ve crippled the Agency''s regional power, but you’ve also ensured that you have no place left to hide. You are a ghost in a world you just set ablaze.</em>', '/media/achievement/the-anarchist.jpeg', 'A hooded figure standing amid burning streets and smoke.');
INSERT OR IGNORE INTO achievements (id, name, node_id, description, image, image_alt) VALUES ('the-ultimate-survivor', 'THE ULTIMATE SURVIVOR', 'page-95', '<em>You played the Agency, the rebels, and the politicians against each other and walked away with the pot. You didn''t save the world, but you saved yourself. In the end, you were the only ''Asset'' that mattered.</em>', '/media/achievement/the-ultimate-survivor.jpeg', 'A relaxed man in sunglasses holding a drink beside a tropical waterfront.');
INSERT OR IGNORE INTO achievements (id, name, node_id, description, image, image_alt) VALUES ('no-way-back', 'No Way Back', 'page-124', '<em>If you are seen walking besides a snake.. You deserve to be killed; a million times before the snake</em>', '/media/achievement/no-way-back.jpeg', 'A man in a dark coat walking toward the viewer across a burning, collapsed bridge.');
INSERT OR IGNORE INTO achievements (id, name, node_id, description, image, image_alt) VALUES ('cat-and-mouse', 'CAT AND MOUSE', 'page-134', '<em>Your old life went up in smoke, and now the real game begins—two weeks, six months, or forever, until Danfuga is in the ground.</em>', '/media/achievement/cat-and-mouse.jpeg', 'A black cat chasing a mouse through a rain-soaked alley.');
INSERT OR IGNORE INTO achievements (id, name, node_id, description, image, image_alt) VALUES ('a-hair-s-breadth', 'A HAIR’S BREADTH', 'page-144', '<em>One inch off the mark is all it takes to turn a clean assassination into your own funeral. Eeyah, pele.</em>', '/media/achievement/a-hairs-breadth.jpeg', 'A hand reaching for a broken rope above a rain-soaked city street.');
INSERT OR IGNORE INTO achievements (id, name, node_id, description, image, image_alt) VALUES ('the-machiavellian', 'THE MACHIAVELLIAN', 'page-168', '<em>You didn''t just break the machine; you used a friend as fuel to keep it burning. You are no longer a victim of the Agency’s logic—you are its master. Agba odaju</em>', '/media/achievement/the-machiavellian.jpeg', 'A masked masquerade figure in elaborate traditional-looking robes in a dark alley.');
INSERT OR IGNORE INTO achievements (id, name, node_id, description, image, image_alt) VALUES ('the-glitch', 'THE GLITCH', 'page-175', '<em>You didn''t survive the mission, but you ensured the mission survived you. You died a traitor to the Agency, but a hero to the truth.</em>', '/media/achievement/the-glitch.jpeg', 'A row of matchsticks, some burnt and smoking and others still burning.');
INSERT OR IGNORE INTO achievements (id, name, node_id, description, image, image_alt) VALUES ('usefool-hero', 'USEFOOL HERO', 'page-189', '<em>You did exactly what you were asked. You were the perfect weapon. And because you never asked ''why,'' you''ll never know what may have been.</em>', '/media/achievement/usefool-hero.jpeg', 'A blindfolded man riding a motorcycle on a wet city bridge at night.');
INSERT OR IGNORE INTO achievements (id, name, node_id, description, image, image_alt) VALUES ('edge-of-the-blade', 'EDGE OF THE BLADE', 'page-217', '<em>Precision and speed keep you alive; cruelty and blind spots get you killed. When you trade clean execution for sadism and leave an angle unchecked, the room bites back</em>', '/media/achievement/edge-of-the-blade.jpeg', 'A large worn metal blade lying on a concrete floor.');
INSERT OR IGNORE INTO achievements (id, name, node_id, description, image, image_alt) VALUES ('stubborn-to-the-bone', 'STUBBORN TO THE BONE', 'page-227', '', '/media/achievement/stubborn-to-the-bone.jpeg', 'A stubborn-looking goat standing in heavy rain on a flooded street.');
INSERT OR IGNORE INTO achievements (id, name, node_id, description, image, image_alt) VALUES ('brutal-honesty', 'Brutal Honesty', 'page-246', '<em>Told the truth to the wrong people in the wrong yard—and got a free lesson in why honesty isn''t always the best play.</em>', '/media/achievement/brutal-honesty.jpeg', 'A worn yellow chainsaw against a dark red background.');
INSERT OR IGNORE INTO achievements (id, name, node_id, description, image, image_alt) VALUES ('brain-left-in-the-drafts', 'Brain Left in the Drafts', 'page-287', '<em>Zero evidence of a virus, zero exit strategy, and a masterclass in not thinking a single step ahead</em>', '/media/achievement/brain-left-in-the-drafts.jpeg', 'A confused cartoon character wearing a cooking pot as a hat and holding a banana and wooden spoon.');
INSERT OR IGNORE INTO achievements (id, name, node_id, description, image, image_alt) VALUES ('into-the-muck', 'INTO THE MUCK', 'page-291', '<em>Congratulations, Sherlock—nobody asked you to come out here, and look where snooping got you</em>', '/media/achievement/into-the-muck.jpeg', 'Pigs standing in a muddy enclosure beside a skull.');
INSERT OR IGNORE INTO achievements (id, name, node_id, description, image, image_alt) VALUES ('international-enforcer', 'International Enforcer', 'page-323', '<em>You didn’t expose the machine. You just got hired to oil it from air-conditioned comfort.</em>', '/media/achievement/international-enforcer.jpeg', 'A pirate captain in a red coat holding a spyglass, with a ship behind him.');
INSERT OR IGNORE INTO achievements (id, name, node_id, description, image, image_alt) VALUES ('local-enforcer', 'Local Enforcer', 'page-344', '<em>You fought a corrupt empire just to become its unpaid Lagos branch manager.. without pension o! Kai 🤦🏽‍♂️</em>', '/media/achievement/local-enforcer.jpeg', 'A man standing confidently with a group in a narrow, graffiti-covered alley.');
