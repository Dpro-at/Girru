/**
 * The portable voice models (Settings › Voice) as Downloads items (DOWNLOADS-01).
 * Same pinned revisions, files, sizes and fingerprints as core-ui/scripts/portable-voice-models.json;
 * a test keeps both equal. The voice host uses the files from Downloads when they are there.
 * Generated from that file; edit both together. Names are the Voice page names (one name per thing).
 */
/** Hugging Face serves large files from its file hosts after a redirect; only these are followed. */
export const HF_HOSTS = ['huggingface.co', 'cdn-lfs.hf.co', 'cdn-lfs-us-1.hf.co', 'cdn-lfs-eu-1.hf.co', 'cas-bridge.xethub.hf.co', 'us.aws.cdn.hf.co'];

/** Raw rows; download-list.ts checks them with the rest of the list. */
export const VOICE_DOWNLOADS: unknown[] = [
  {
    "id": "voice-chatterbox-torch",
    "name": "Natural voice for any computer",
    "publisher": "Resemble AI",
    "summary": "Speaks 23 languages and can copy a voice. Runs on the processor or graphics card.",
    "group": "models",
    "platforms": [
      "darwin-arm64",
      "win32-x64",
      "linux-x64"
    ],
    "usedBy": [
      "Voice"
    ],
    "licence": {
      "id": "MIT",
      "words": "MIT licence: free to use, also in your own work. Keep the licence note with the files.",
      "terms": "https://huggingface.co/ResembleAI/chatterbox",
      "accept": false
    },
    "set": {
      "base": "https://huggingface.co/ResembleAI/chatterbox/resolve/5bb1f6ee58e50c3b8d408bc82a6d3740c2db6e18/",
      "hosts": HF_HOSTS,
      "revision": "5bb1f6ee58e50c3b8d408bc82a6d3740c2db6e18",
      "files": [
        {
          "path": "Cangjie5_TC.json",
          "bytes": 1920163,
          "git": "d77891f84ca1db0d6f7058a4ee081d4bb0bfe88e"
        },
        {
          "path": "conds.pt",
          "bytes": 107374,
          "sha256": "6552d70568833628ba019c6b03459e77fe71ca197d5c560cef9411bee9d87f4e"
        },
        {
          "path": "grapheme_mtl_merged_expanded_v1.json",
          "bytes": 69989,
          "git": "d27fb3f2fd38ca39b7bbfbf83a13b3c617e551df"
        },
        {
          "path": "s3gen.pt",
          "bytes": 1057165844,
          "sha256": "9b9ff07e60b20c136e2b1b3d7563a24604e8d2c4c267888d1ee929dd0151d2a3"
        },
        {
          "path": "t3_mtl23ls_v2.safetensors",
          "bytes": 2143989752,
          "sha256": "b1237586127ce98e7800a68e49938eb5092846862aabcb6e17b2fda7889a6c75"
        },
        {
          "path": "ve.pt",
          "bytes": 5698626,
          "sha256": "4b16d836bc598509860f6fa068165a8bb5e9ac84f05582dfcf278a5a372879f1"
        }
      ]
    }
  },
  {
    "id": "voice-supertonic-3",
    "name": "Compact voice",
    "publisher": "Supertone",
    "summary": "A small voice for many languages, Arabic included. Runs on the processor.",
    "group": "models",
    "platforms": [
      "darwin-arm64",
      "darwin-x64",
      "win32-x64",
      "linux-x64"
    ],
    "usedBy": [
      "Voice"
    ],
    "licence": {
      "id": "MIT runtime / OpenRAIL-M weights",
      "words": "MIT for the code; the voice weights use the OpenRAIL-M licence, which forbids some harmful uses. Supertone's words decide.",
      "terms": "https://huggingface.co/supertone-oss-archive/supertonic-3",
      "accept": true
    },
    "set": {
      "base": "https://huggingface.co/supertone-oss-archive/supertonic-3/resolve/aafc6e32416a594460b32413efc49d7fe4ce6d46/",
      "hosts": HF_HOSTS,
      "revision": "aafc6e32416a594460b32413efc49d7fe4ce6d46",
      "files": [
        {
          "path": "LICENSE",
          "bytes": 15007,
          "git": "1e2cbe6cef94c8cdf3ed1fcebc0f5317ca7ad5a1"
        },
        {
          "path": "README.md",
          "bytes": 9189,
          "git": "6f4f5c5d7afbe9d45bc107ebc9c6629c3ea5c135"
        },
        {
          "path": "config.json",
          "bytes": 174,
          "git": "19c2e8b0aa701c1017ca22a22cd519354854e4b1"
        },
        {
          "path": "onnx/duration_predictor.onnx",
          "bytes": 3700147,
          "sha256": "c3eb91414d5ff8a7a239b7fe9e34e7e2bf8a8140d8375ffb14718b1c639325db"
        },
        {
          "path": "onnx/text_encoder.onnx",
          "bytes": 36416150,
          "sha256": "c7befd5ea8c3119769e8a6c1486c4edc6a3bc8365c67621c881bbb774b9902ff"
        },
        {
          "path": "onnx/tts.json",
          "bytes": 8253,
          "git": "28575b0793c92607a0f0a292550df9bd17709a79"
        },
        {
          "path": "onnx/unicode_indexer.json",
          "bytes": 277676,
          "git": "3aaf4d33024aff0be455633c24b3636b3a810150"
        },
        {
          "path": "onnx/vector_estimator.onnx",
          "bytes": 256534781,
          "sha256": "883ac868ea0275ef0e991524dc64f16b3c0376efd7c320af6b53f5b780d7c61c"
        },
        {
          "path": "onnx/vocoder.onnx",
          "bytes": 101424195,
          "sha256": "085de76dd8e8d5836d6ca66826601f615939218f90e519f70ee8a36ed2a4c4ba"
        },
        {
          "path": "voice_styles/F1.json",
          "bytes": 292046,
          "git": "421365f307ed1535d8da16845031d0e9fa3e60c5"
        },
        {
          "path": "voice_styles/F2.json",
          "bytes": 292423,
          "git": "b09a3a433df8a4856d1d7d64736a56ddf37a4ea3"
        },
        {
          "path": "voice_styles/F3.json",
          "bytes": 290794,
          "git": "a366f94c77c4b440404071f1a52bed3ccf83a5ff"
        },
        {
          "path": "voice_styles/F4.json",
          "bytes": 291808,
          "git": "39c78a52795320c6101b7eaf984c0e2352fbdc18"
        },
        {
          "path": "voice_styles/F5.json",
          "bytes": 291479,
          "git": "06983f8816ad00a8eeb7efd37a33d457587e16f8"
        },
        {
          "path": "voice_styles/M1.json",
          "bytes": 291748,
          "git": "bddfff85a7c4c140c11620bd7005d86681dccdac"
        },
        {
          "path": "voice_styles/M2.json",
          "bytes": 292055,
          "git": "602ff6c4d6d48cdb71c37461f7c175d71fe8b34b"
        },
        {
          "path": "voice_styles/M3.json",
          "bytes": 290198,
          "git": "000b60436b77619b933fdc33628ad737595e6794"
        },
        {
          "path": "voice_styles/M4.json",
          "bytes": 291522,
          "git": "aae253ae81185fa06a6469c3f1cdff04ed121ddf"
        },
        {
          "path": "voice_styles/M5.json",
          "bytes": 291469,
          "git": "0536b252698830f8536c077edcb94e1ce4768ab6"
        }
      ]
    }
  },
  {
    "id": "voice-kitten-nano",
    "name": "English only, tiny",
    "publisher": "KittenML",
    "summary": "A very small English voice. Runs on the processor.",
    "group": "models",
    "platforms": [
      "darwin-arm64",
      "darwin-x64",
      "win32-x64",
      "linux-x64"
    ],
    "usedBy": [
      "Voice"
    ],
    "licence": {
      "id": "Apache-2.0",
      "words": "Apache 2.0 licence: free to use, also in your own work. Keep the licence note with the files.",
      "terms": "https://huggingface.co/KittenML/kitten-tts-nano-0.1",
      "accept": false
    },
    "set": {
      "base": "https://huggingface.co/KittenML/kitten-tts-nano-0.1/resolve/7d99aae46867223af52d5ea16d076d8839ce1a2e/",
      "hosts": HF_HOSTS,
      "revision": "7d99aae46867223af52d5ea16d076d8839ce1a2e",
      "files": [
        {
          "path": "README.md",
          "bytes": 1141,
          "git": "6a136b236220d1b36851e7f2a66667e87e987d84"
        },
        {
          "path": "config.json",
          "bytes": 177,
          "git": "37a1a9c9cafd684eb1786e262fa9c10fa6eed694"
        },
        {
          "path": "kitten_tts_nano_v0_1.onnx",
          "bytes": 23847845,
          "sha256": "8818e8f06eb34bc9d17ba3987a9b513c5759e2f5f119b1242cfbb503d12bdc0a"
        },
        {
          "path": "voices.npz",
          "bytes": 10294,
          "sha256": "d1f3b3ce46c5fa79fa0019824bf572fea74f6a84c88b079cfecd700118d00b62"
        }
      ]
    }
  },
  {
    "id": "voice-piper-voices",
    "name": "Fast voice",
    "publisher": "Rhasspy",
    "summary": "One Arabic and one English voice. Small and fast.",
    "group": "models",
    "platforms": [
      "darwin-arm64",
      "darwin-x64",
      "win32-x64",
      "linux-x64"
    ],
    "usedBy": [
      "Voice"
    ],
    "licence": {
      "id": "GPL-3.0 runtime / separate voice terms",
      "words": "Each voice has its own terms from the people who recorded it (see its model card). Their words decide.",
      "terms": "https://huggingface.co/rhasspy/piper-voices",
      "accept": true
    },
    "set": {
      "base": "https://huggingface.co/rhasspy/piper-voices/resolve/b4e358ffcb232591bf73a540e70f7de528e4174a/",
      "hosts": HF_HOSTS,
      "revision": "b4e358ffcb232591bf73a540e70f7de528e4174a",
      "files": [
        {
          "path": "ar/ar_JO/kareem/medium/MODEL_CARD",
          "bytes": 283,
          "git": "5499b54a46815442889e683c2e4fdaa00a4b1109"
        },
        {
          "path": "ar/ar_JO/kareem/medium/ar_JO-kareem-medium.onnx",
          "bytes": 63201294,
          "sha256": "9e95cab07b679da603bba17c4dec7ab3111320571964ee95c0379603c086491e"
        },
        {
          "path": "ar/ar_JO/kareem/medium/ar_JO-kareem-medium.onnx.json",
          "bytes": 5024,
          "git": "b59e045bb026c7000fb0d4f8269d0cfbff4e8989"
        },
        {
          "path": "en/en_US/lessac/medium/MODEL_CARD",
          "bytes": 351,
          "git": "c0b9a3d60eb5b2e852aedb2a806031f85d02d40b"
        },
        {
          "path": "en/en_US/lessac/medium/en_US-lessac-medium.onnx",
          "bytes": 63201294,
          "sha256": "5efe09e69902187827af646e1a6e9d269dee769f9877d17b16b1b46eeaaf019f"
        },
        {
          "path": "en/en_US/lessac/medium/en_US-lessac-medium.onnx.json",
          "bytes": 4885,
          "git": "c67cea2c9a7a6501d89f7b2cdff411bc49e54a28"
        }
      ]
    }
  }
];

/**
 * Listening (speech to text, local-stt.ts): the Whisper models whisper.cpp publishes, pinned at one revision.
 * local-stt uses the copy in Downloads when ~/.local/share/dpro/whisper has none.
 */
const WHISPER_BASE = 'https://huggingface.co/ggerganov/whisper.cpp/resolve/5359861c739e955e79d9a303bcbc70fb988958b1/';
export const WHISPER_DOWNLOADS: unknown[] = [
  {
    id: 'whisper-large',
    name: 'Whisper large',
    publisher: 'OpenAI, packed by whisper.cpp',
    summary: 'Understands speech best, dialects included. Used for listening when it is here.',
    group: 'models',
    usedBy: ['Voice'],
    licence: { id: 'MIT', words: 'MIT licence: free to use, also in your own work.', terms: 'https://github.com/openai/whisper/blob/main/LICENSE' },
    file: { url: `${WHISPER_BASE}ggml-large-v3-q5_0.bin`, hosts: HF_HOSTS, bytes: 1081140203, sha256: 'd75795ecff3f83b5faa89d1900604ad8c780abd5739fae406de19f23ecd98ad1', kind: 'file', name: 'ggml-large-v3-q5_0.bin' },
  },
  {
    id: 'whisper-large-fast',
    name: 'Whisper large, faster',
    publisher: 'OpenAI, packed by whisper.cpp',
    summary: 'Listens faster with a little less care. Used when Whisper large is not here.',
    group: 'models',
    usedBy: ['Voice'],
    licence: { id: 'MIT', words: 'MIT licence: free to use, also in your own work.', terms: 'https://github.com/openai/whisper/blob/main/LICENSE' },
    file: { url: `${WHISPER_BASE}ggml-large-v3-turbo-q5_0.bin`, hosts: HF_HOSTS, bytes: 574041195, sha256: '394221709cd5ad1f40c46e6031ca61bce88931e6e088c188294c6d5a55ffa7e2', kind: 'file', name: 'ggml-large-v3-turbo-q5_0.bin' },
  },
];

/**
 * The Apple-chip voice models (Natural voice, Voice designer) as Downloads items. Generated from
 * core-ui/scripts/apple-voice-models.json (a test keeps both equal); the voice engine uses the copy in Downloads.
 */
export const APPLE_VOICE_DOWNLOADS: unknown[] = [
  {
    "id": "voice-chatterbox-multilingual-v3",
    "name": "Natural voice",
    "publisher": "Resemble AI, for Apple chips",
    "summary": "Sounds most human, copies a voice and speaks 23 languages. Apple chip only.",
    "licence": {
      "id": "MIT",
      "words": "MIT licence: free to use, also in your own work. Its speech tokenizer part names no licence.",
      "terms": "https://huggingface.co/mlx-community/chatterbox-multilingual-v3",
      "accept": false
    },
    "group": "models",
    "platforms": [
      "darwin-arm64"
    ],
    "usedBy": [
      "Voice"
    ],
    "set": {
      "base": "https://huggingface.co/mlx-community/chatterbox-multilingual-v3/resolve/03565773edd72e949572557597af8063bb49a18a/",
      "hosts": HF_HOSTS,
      "revision": "03565773edd72e949572557597af8063bb49a18a",
      "files": [
        {
          "path": "Cangjie5_TC.json",
          "bytes": 1920163,
          "git": "d77891f84ca1db0d6f7058a4ee081d4bb0bfe88e"
        },
        {
          "path": "README.md",
          "bytes": 1289,
          "git": "1227f0d11d0e9b5c73b27acd19045d8954a42ba4"
        },
        {
          "path": "config.json",
          "bytes": 666,
          "git": "d53329554e3ca5e3cf7441a9e9cbe0893251b8b1"
        },
        {
          "path": "model.safetensors",
          "bytes": 2711113780,
          "sha256": "e702f2c441e040bd360e59a86c85d462539759d665e41cfd1938adadd74187a3"
        },
        {
          "path": "tokenizer.json",
          "bytes": 69989,
          "git": "d27fb3f2fd38ca39b7bbfbf83a13b3c617e551df"
        },
        {
          "path": "s3-tokenizer/README.md",
          "bytes": 459,
          "git": "0f7d26c02743dc16f9ea37eff62dd1a38ff1aa6c",
          "source": {
            "base": "https://huggingface.co/mlx-community/S3TokenizerV2/resolve/e0c9886f0e1c35ae85b1f27277416fb19fc72bec/",
            "path": "README.md"
          }
        },
        {
          "path": "s3-tokenizer/config.json",
          "bytes": 126,
          "git": "59938193a24f642ca668d3f692be0a4c2964afcc",
          "source": {
            "base": "https://huggingface.co/mlx-community/S3TokenizerV2/resolve/e0c9886f0e1c35ae85b1f27277416fb19fc72bec/",
            "path": "config.json"
          }
        },
        {
          "path": "s3-tokenizer/model.safetensors",
          "bytes": 494868984,
          "sha256": "928726bc1f206a613d36b8f49e297eae9c5593a21bf9b92ddfe2c23f85eb92cc",
          "source": {
            "base": "https://huggingface.co/mlx-community/S3TokenizerV2/resolve/e0c9886f0e1c35ae85b1f27277416fb19fc72bec/",
            "path": "model.safetensors"
          }
        }
      ]
    }
  },
  {
    "id": "voice-voice-design-4bit",
    "name": "Voice designer",
    "publisher": "Qwen, for Apple chips",
    "summary": "Makes a new voice from a description. Apple chip only.",
    "licence": {
      "id": "Apache-2.0",
      "words": "Apache 2.0 licence: free to use.",
      "terms": "https://huggingface.co/mlx-community/Qwen3-TTS-12Hz-1.7B-VoiceDesign-4bit",
      "accept": false
    },
    "group": "models",
    "platforms": [
      "darwin-arm64"
    ],
    "usedBy": [
      "Voice"
    ],
    "set": {
      "base": "https://huggingface.co/mlx-community/Qwen3-TTS-12Hz-1.7B-VoiceDesign-4bit/resolve/5c390979e4b93af5f2932f90742ca99c7dd04687/",
      "hosts": HF_HOSTS,
      "revision": "5c390979e4b93af5f2932f90742ca99c7dd04687",
      "files": [
        {
          "path": "README.md",
          "bytes": 1068,
          "git": "adf557c15facb95ce8e352bcb45716f5fbb5d991"
        },
        {
          "path": "config.json",
          "bytes": 5437,
          "git": "6683911a4a79648a8d0ea01709d666ab08de361f"
        },
        {
          "path": "generation_config.json",
          "bytes": 245,
          "git": "1872b16d4535564abf2db5d6debe6cddd82b7f2e"
        },
        {
          "path": "merges.txt",
          "bytes": 1671839,
          "git": "20024bfe7c83998e9aeaf98a0cd6a2ce6306c2f0"
        },
        {
          "path": "model.safetensors",
          "bytes": 1625226859,
          "sha256": "d8627de7ef411f6775182925059e140a9e1edb1fde8feeb540b4fba0edee1e58"
        },
        {
          "path": "model.safetensors.index.json",
          "bytes": 71786,
          "git": "914561eb3f7e5e8db03e88a1b47e77c243dacc22"
        },
        {
          "path": "preprocessor_config.json",
          "bytes": 127,
          "git": "0525dd953bb9241912f7147666f0d535165d5d4f"
        },
        {
          "path": "speech_tokenizer/config.json",
          "bytes": 2336,
          "git": "06cc8dc4c5ec8a1929086b71b98c313020d9268b"
        },
        {
          "path": "speech_tokenizer/configuration.json",
          "bytes": 76,
          "git": "ab58e2eaf53cd14a1a2a7527d9261ceea93a24cd"
        },
        {
          "path": "speech_tokenizer/model.safetensors",
          "bytes": 682293092,
          "sha256": "836b7b357f5ea43e889936a3709af68dfe3751881acefe4ecf0dbd30ba571258"
        },
        {
          "path": "speech_tokenizer/preprocessor_config.json",
          "bytes": 234,
          "git": "ba40914f4f49ab98a8ca545d4892ef7291a39592"
        },
        {
          "path": "tokenizer_config.json",
          "bytes": 7344,
          "git": "6ff9fd60cc623bb54bbd603cbd418c97a11528d7"
        },
        {
          "path": "vocab.json",
          "bytes": 2776833,
          "git": "4783fe10ac3adce15ac8f358ef5462739852c569"
        }
      ]
    }
  }
];
