# NIST ACVP vectors for QSL tests

`nist-acvp-mlkem768-mldsa65.json.gz` holds known-answer test vectors from NIST's
Automated Cryptographic Validation Protocol server, used by `test/qsl-core.test.mjs`.

- Source: https://github.com/usnistgov/ACVP-Server, commit `c719d09ba78c58c8a2083f0967c23fafb2e088bc`
- Files: `gen-val/json-files/{ML-KEM-keyGen-FIPS203,ML-KEM-encapDecap-FIPS203,ML-DSA-keyGen-FIPS204,ML-DSA-sigVer-FIPS204}/internalProjection.json`
- Licence: work of the U.S. Government (NIST), public domain in the United States (17 U.S.C. 105).
- Trimmed to ML-KEM-768 and ML-DSA-65: the first 10 cases of each AFT group and every case of each VAL group, unused fields removed.
  The source commit and the selection are also recorded inside the file (`source`).
- Gzipped so secret scanners do not read the published test keys as real secrets. These keys are public test data and protect nothing.
