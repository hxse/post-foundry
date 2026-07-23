import type { AccountRegistryConfig } from "./registry";

const exampleAccountRegistryConfig = {
  "version": 1,
  "global": {
    "default_timezone": "Asia/Shanghai",
    "default_language": "zh-CN",
    "safety": {
      "online_debug_requires_user_request": true,
      "x_browser_access": "forbidden"
    }
  },
  "accounts": [
    {
      "account_uuid": "018f8a6d-7f31-7b0a-a8b2-1c0adca0e001",
      "account_key": "zh-tech",
      "display_name": "Chinese Tech",
      "platform": "x",
      "language": "zh-CN",
      "enabled": true,
      "config_version": 1,
      "topics": {
        "include": [
          "AI",
          "finance",
          "open_source",
          "frontier_tech",
          "digital_nomad"
        ],
        "exclude": [
          "politics",
          "gender_war",
          "social_issues"
        ]
      },
      "posting": {
        "daily_max": 4,
        "cooldown_minutes": 90,
        "real_posting_enabled": false
      },
      "notifications": { "telegram": { "enabled": true, "manual_candidate_daily_max": 2, "dedupe_hours": 24, "transient_failure_threshold": 3 } },
      "data_sources": {
        "public_x": {
          "provider": "twitterapi.io",
          "enabled": true,
          "max_requests_per_run": 30
        }
      },
      "style": {
        "voice": "natural, concise, analytical",
        "rules": [
          "avoid hype",
          "prefer concrete claims",
          "separate facts from opinion"
        ],
        "banned_phrases": [
          "smoke test",
          "PostFoundry"
        ]
      }
    },
    {
      "account_uuid": "018f8a6d-7f31-7b0a-a8b2-1c0adca0e002",
      "account_key": "en-tech",
      "display_name": "English Tech",
      "platform": "x",
      "language": "en-US",
      "enabled": true,
      "config_version": 1,
      "topics": {
        "include": [
          "ai_infra",
          "fintech",
          "open_source",
          "devtools",
          "silicon_valley"
        ],
        "exclude": [
          "election_process_claims",
          "culture_war"
        ]
      },
      "posting": {
        "daily_max": 4,
        "cooldown_minutes": 90,
        "real_posting_enabled": false
      },
      "notifications": { "telegram": { "enabled": true, "manual_candidate_daily_max": 2, "dedupe_hours": 24, "transient_failure_threshold": 3 } },
      "data_sources": {
        "public_x": {
          "provider": "twitterapi.io",
          "enabled": true,
          "max_requests_per_run": 30
        }
      },
      "style": {
        "voice": "calm, precise, builder-oriented",
        "rules": [
          "avoid culture war",
          "prefer primary sources",
          "keep claims auditable"
        ],
        "banned_phrases": [
          "smoke test",
          "PostFoundry"
        ]
      }
    }
  ],
  "x_identities": [
    {
      "account_uuid": "018f8a6d-7f31-7b0a-a8b2-1c0adca0e001",
      "x_user_id": "example-zh-user-id",
      "x_handle": "example_zh",
      "oauth_token_status": "missing"
    },
    {
      "account_uuid": "018f8a6d-7f31-7b0a-a8b2-1c0adca0e002",
      "x_user_id": "example-en-user-id",
      "x_handle": "example_en",
      "oauth_token_status": "missing"
    }
  ]
} satisfies AccountRegistryConfig;

export function createExampleAccountRegistryConfig(): AccountRegistryConfig {
  return JSON.parse(JSON.stringify(exampleAccountRegistryConfig)) as AccountRegistryConfig;
}
