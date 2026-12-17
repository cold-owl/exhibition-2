CREATE TABLE IF NOT EXISTS surveys (
  version INTEGER PRIMARY KEY AUTOINCREMENT,
  title TEXT NOT NULL,
  subtitle TEXT NOT NULL,
  questions_json TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS responses (
  id TEXT PRIMARY KEY,
  survey_version INTEGER NOT NULL,
  answers_json TEXT NOT NULL,
  demographics_json TEXT NOT NULL,
  device_type TEXT NOT NULL,
  completion_time INTEGER NOT NULL,
  submitted_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_responses_version ON responses(survey_version, submitted_at DESC);

CREATE TABLE IF NOT EXISTS starts (
  id TEXT PRIMARY KEY,
  device_type TEXT NOT NULL,
  started_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS aggregates (
  survey_version INTEGER NOT NULL,
  metric_key TEXT NOT NULL,
  option_key TEXT NOT NULL,
  count INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (survey_version, metric_key, option_key)
);

INSERT INTO surveys (title, subtitle, questions_json, updated_at) VALUES (
  'Sports & Society Exhibition Survey',
  'Share your thoughts in under 60 seconds',
  '[
    {"id":"q_interest","order":1,"active":true,"type":"single_choice","required":true,"prompt":"Do you follow or play any sport regularly?","options":["Yes","No","Not Sure"]},
    {"id":"q_impact","order":2,"active":true,"type":"single_choice","required":true,"prompt":"What is the biggest impact of sports on society?","options":["Health & Fitness","National Pride","Jobs & Economy","Entertainment"]},
    {"id":"q_schools","order":3,"active":true,"type":"single_choice","required":true,"prompt":"Should schools dedicate more time to sports?","options":["Yes","No","Maybe"]},
    {"id":"q_support","order":4,"active":true,"type":"single_choice","required":true,"prompt":"Who do you most enjoy cheering for?","options":["My Country","My State/Region","Favorite Players","Family/Friends Support It"]},
    {"id":"q_inspire","order":5,"active":true,"type":"single_choice","required":true,"prompt":"Has a sporting event ever inspired you to get active?","options":["Yes","No","Sometimes"]}
  ]',
  datetime('now')
);