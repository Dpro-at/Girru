/**
 * Girru model provider manifest, version 1 (JSON Schema). Data only.
 * The same schema is published with the provider kit; rules it cannot express are in manifest.ts.
 */
export const PROVIDER_SCHEMA = {
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "$id": "https://girru.dev/schemas/provider-1.schema.json",
  "title": "Girru model provider manifest, version 1",
  "description": "Describes a hosted model API that speaks the OpenAI chat completions format. Data only: nothing in this file is ever run. Rules a schema cannot express (host checks, file checks) are in validate.mjs.",
  "type": "object",
  "additionalProperties": false,
  "required": [
    "schemaVersion",
    "kind",
    "id",
    "name",
    "summary",
    "maker",
    "version",
    "updated",
    "website",
    "docsUrl",
    "supportUrl",
    "api",
    "models",
    "capabilities",
    "privacy",
    "pricing",
    "test"
  ],
  "properties": {
    "schemaVersion": {
      "const": 1
    },
    "kind": {
      "const": "provider"
    },
    "id": {
      "type": "string",
      "pattern": "^[a-z][a-z0-9]*(-[a-z0-9]+)*$",
      "minLength": 2,
      "maxLength": 32,
      "description": "Permanent. Same as the folder name."
    },
    "name": {
      "type": "string",
      "minLength": 2,
      "maxLength": 40
    },
    "summary": {
      "type": "string",
      "minLength": 20,
      "maxLength": 140
    },
    "maker": {
      "type": "string",
      "minLength": 2,
      "maxLength": 80,
      "description": "The legal or trading name of the company that runs the API."
    },
    "version": {
      "type": "string",
      "pattern": "^\\d{1,4}\\.\\d{1,4}\\.\\d{1,4}$"
    },
    "updated": {
      "type": "string",
      "pattern": "^20\\d{2}-(0[1-9]|1[0-2])-(0[1-9]|[12]\\d|3[01])$"
    },
    "website": {
      "$ref": "#/$defs/link"
    },
    "docsUrl": {
      "$ref": "#/$defs/link"
    },
    "supportUrl": {
      "$ref": "#/$defs/link",
      "description": "Where a user, or a maintainer, reaches you when the API fails."
    },
    "statusUrl": {
      "$ref": "#/$defs/link"
    },
    "api": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "protocol",
        "baseUrl",
        "auth"
      ],
      "properties": {
        "protocol": {
          "const": "openai-chat-completions"
        },
        "baseUrl": {
          "type": "string",
          "pattern": "^https://[a-z0-9.-]+(/[A-Za-z0-9._~-]+)*$",
          "maxLength": 200,
          "description": "Without a final slash. Girru adds /models and /chat/completions."
        },
        "auth": {
          "type": "object",
          "additionalProperties": false,
          "required": [
            "type"
          ],
          "properties": {
            "type": {
              "enum": [
                "bearer",
                "header"
              ],
              "description": "How a key is sent. A sign-in is always sent as \"Authorization: Bearer\"."
            },
            "header": {
              "enum": [
                "x-api-key",
                "api-key"
              ],
              "description": "Only with type \"header\"."
            },
            "keyPageUrl": {
              "$ref": "#/$defs/link",
              "description": "The page where a user creates a key. Leave it out only when users cannot use a key and signIn is there."
            },
            "signIn": {
              "type": "object",
              "additionalProperties": false,
              "required": [
                "flow",
                "clientId",
                "tokenUrl"
              ],
              "description": "Optional: users sign in on your page instead of pasting a key. Public OAuth client, never a secret.",
              "properties": {
                "flow": {
                  "enum": [
                    "browser",
                    "code"
                  ],
                  "description": "\"browser\": authorization code with PKCE (S256). \"code\": the device flow, where the user types a short code on your page."
                },
                "clientId": {
                  "type": "string",
                  "pattern": "^[A-Za-z0-9][A-Za-z0-9._:/-]*$",
                  "minLength": 2,
                  "maxLength": 200,
                  "description": "The public id you gave Girru as an app. It is not a secret."
                },
                "authorizeUrl": {
                  "$ref": "#/$defs/endpoint",
                  "description": "Your sign-in page. Only with flow \"browser\"."
                },
                "deviceUrl": {
                  "$ref": "#/$defs/endpoint",
                  "description": "Where Girru asks for a code. Only with flow \"code\"."
                },
                "pageUrl": {
                  "$ref": "#/$defs/endpoint",
                  "description": "The page where the user types the code. Only with flow \"code\"."
                },
                "tokenUrl": {
                  "$ref": "#/$defs/endpoint"
                },
                "revokeUrl": {
                  "$ref": "#/$defs/endpoint",
                  "description": "Optional: ends a sign-in when the user removes you."
                },
                "scopes": {
                  "type": "array",
                  "minItems": 1,
                  "maxItems": 10,
                  "uniqueItems": true,
                  "items": {
                    "type": "string",
                    "pattern": "^[A-Za-z0-9][A-Za-z0-9._:/-]*$",
                    "maxLength": 80
                  },
                  "description": "Only what chat and the model list need."
                }
              }
            }
          }
        }
      }
    },
    "models": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "source"
      ],
      "properties": {
        "source": {
          "enum": [
            "api",
            "manifest"
          ],
          "description": "\"api\": Girru asks GET /models. \"manifest\": the list below is used."
        },
        "list": {
          "type": "array",
          "minItems": 1,
          "maxItems": 100,
          "items": {
            "type": "object",
            "additionalProperties": false,
            "required": [
              "id",
              "name"
            ],
            "properties": {
              "id": {
                "$ref": "#/$defs/modelId"
              },
              "name": {
                "type": "string",
                "minLength": 1,
                "maxLength": 80
              },
              "contextTokens": {
                "type": "integer",
                "minimum": 2048,
                "maximum": 10000000
              },
              "tools": {
                "type": "boolean"
              },
              "imageInput": {
                "type": "boolean"
              }
            }
          }
        }
      }
    },
    "capabilities": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "streaming",
        "tools",
        "imageInput",
        "reasoning"
      ],
      "properties": {
        "streaming": {
          "const": true,
          "description": "Girru chat needs streaming."
        },
        "tools": {
          "type": "boolean"
        },
        "imageInput": {
          "type": "boolean"
        },
        "reasoning": {
          "type": "boolean",
          "description": "Sends thinking as delta.reasoning_content or delta.reasoning."
        }
      }
    },
    "limits": {
      "type": "object",
      "additionalProperties": false,
      "properties": {
        "requestsPerMinute": {
          "type": "integer",
          "minimum": 1,
          "maximum": 1000000
        },
        "firstTokenSeconds": {
          "type": "integer",
          "minimum": 5,
          "maximum": 300,
          "description": "How long the first piece may take. Default 60."
        },
        "docsUrl": {
          "$ref": "#/$defs/link"
        }
      }
    },
    "privacy": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "policyUrl",
        "termsUrl",
        "regions",
        "trainsOnUserData",
        "retentionDays",
        "forwardsToOthers"
      ],
      "properties": {
        "policyUrl": {
          "$ref": "#/$defs/link"
        },
        "termsUrl": {
          "$ref": "#/$defs/link"
        },
        "regions": {
          "type": "array",
          "minItems": 1,
          "maxItems": 20,
          "uniqueItems": true,
          "items": {
            "type": "string",
            "pattern": "^(EU|[A-Z]{2}|global)$"
          },
          "description": "Country codes, \"EU\" or \"global\", where requests are processed."
        },
        "trainsOnUserData": {
          "enum": [
            "no",
            "opt-in",
            "opt-out",
            "yes"
          ]
        },
        "retentionDays": {
          "type": [
            "integer",
            "null"
          ],
          "minimum": 0,
          "maximum": 36500,
          "description": "Days prompts and answers are kept. 0 = not kept. null = no fixed limit."
        },
        "forwardsToOthers": {
          "type": "boolean",
          "description": "true when prompts go on to other companies, as in most routers."
        },
        "subprocessorsUrl": {
          "$ref": "#/$defs/link",
          "description": "Required when forwardsToOthers is true."
        }
      }
    },
    "pricing": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "model",
        "url"
      ],
      "properties": {
        "model": {
          "enum": [
            "free",
            "free_plan",
            "usage",
            "paid"
          ]
        },
        "billedBy": {
          "const": "provider",
          "description": "Required unless model is \"free\"."
        },
        "url": {
          "$ref": "#/$defs/link"
        }
      }
    },
    "test": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "model"
      ],
      "properties": {
        "model": {
          "$ref": "#/$defs/modelId",
          "description": "A small, cheap model used by your own live check."
        }
      }
    }
  },
  "$defs": {
    "link": {
      "type": "string",
      "pattern": "^https://[^\\s@?#]+$",
      "maxLength": 300
    },
    "modelId": {
      "type": "string",
      "pattern": "^[A-Za-z0-9][A-Za-z0-9_.:@/-]*$",
      "maxLength": 80
    },
    "endpoint": {
      "type": "string",
      "pattern": "^https://[a-z0-9.-]+(/[A-Za-z0-9._~-]+)+$",
      "maxLength": 200
    }
  }
} as const;
