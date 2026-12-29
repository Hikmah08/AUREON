# AUREON Stellar Testnet Transaction Evidence

**Checked:** 2026-12-29
**Network:** Stellar Testnet
**Deployed Contract V1:** [`CDKCNHEUSOG7FRRNDDS2KFS7XII3CN4ESPGVUE4E2DX46NUKQMTTYKEH`](https://stellar.expert/explorer/testnet/contract/CDKCNHEUSOG7FRRNDDS2KFS7XII3CN4ESPGVUE4E2DX46NUKQMTTYKEH)

Stellar Expert's contract-filtered transaction history returned 31 indexed records. Each was checked against Testnet Horizon and reported `successful: true`. Of the 31, 30 are contract calls; their transaction XDR was decoded and each invocation target matched the deployed contract ID above. The remaining record is the deployment transaction: its XDR contains a `createContract` operation, its source account matches the contract creator, and its WASM hash matches the contract record.

The transactions document successful Testnet contract activity. They do not prove that every application UI workflow was tested, that settlement involved production-value funds, or that dual founder-and-AI verification is enforced on-chain. In particular, the deployed V1 security limitations described in the [README](../README.md#implemented-prototype-and-limitations) remain unchanged.

## Complete indexed transaction inventory

All dates and times are UTC. Each hash links to its Stellar Expert Testnet transaction page.

| Date and time (UTC) | Operation / function | Transaction |
|---|---|---|
| 2026-12-12 13:33:17 | Deployment (`createContract`) | [4c2a4cdaaf063364bc3a3dd89f654436811e6ab40dfe9da27752b41522273617](https://stellar.expert/explorer/testnet/tx/4c2a4cdaaf063364bc3a3dd89f654436811e6ab40dfe9da27752b41522273617) |
| 2026-12-12 13:39:02 | `create_parent` | [16ab0df6252b179d7075f8d277ee1c1702a8c78c3ad6ad7641a68430b5d6cf24](https://stellar.expert/explorer/testnet/tx/16ab0df6252b179d7075f8d277ee1c1702a8c78c3ad6ad7641a68430b5d6cf24) |
| 2026-12-12 13:40:47 | `create_child` | [64545b2f7df19c39e874d81f15f7eef25e9826e8399c9978a4bd858827a0fbda](https://stellar.expert/explorer/testnet/tx/64545b2f7df19c39e874d81f15f7eef25e9826e8399c9978a4bd858827a0fbda) |
| 2026-12-12 13:40:57 | `create_child` | [d1e5a49f191f4c7cc3e18685dad832f3b612d0cda0aa28bdf8cc63295f12ce43](https://stellar.expert/explorer/testnet/tx/d1e5a49f191f4c7cc3e18685dad832f3b612d0cda0aa28bdf8cc63295f12ce43) |
| 2026-12-15 13:34:53 | `create_parent` | [0bd0c215bae0ab5cb9b1bf4ea7a82980c29678fa9bef2bfc142268850c4af86a](https://stellar.expert/explorer/testnet/tx/0bd0c215bae0ab5cb9b1bf4ea7a82980c29678fa9bef2bfc142268850c4af86a) |
| 2026-12-15 13:36:08 | `create_child` | [06f87174fa9d25a6bd14096242a1cee6d478d1ef2480f5a67221ad085a9117ea](https://stellar.expert/explorer/testnet/tx/06f87174fa9d25a6bd14096242a1cee6d478d1ef2480f5a67221ad085a9117ea) |
| 2026-12-15 13:36:23 | `create_child` | [dd79f0a02fb59e3dad9b555d62d4cfedf147bcd0aa2c66e66864ba61a9589d88](https://stellar.expert/explorer/testnet/tx/dd79f0a02fb59e3dad9b555d62d4cfedf147bcd0aa2c66e66864ba61a9589d88) |
| 2026-12-15 13:37:48 | `fund_parent` | [938d8b5a9f56d2477a1ec40d027cde5e751cc547a3e86a2824bcf9c470c7f63b](https://stellar.expert/explorer/testnet/tx/938d8b5a9f56d2477a1ec40d027cde5e751cc547a3e86a2824bcf9c470c7f63b) |
| 2026-12-15 13:38:58 | `submit_work` | [cf61da497d3f72489aee4c3dbb5c5fae1c29afdf333965dd027e3c0566fcc51c](https://stellar.expert/explorer/testnet/tx/cf61da497d3f72489aee4c3dbb5c5fae1c29afdf333965dd027e3c0566fcc51c) |
| 2026-12-15 13:39:23 | `submit_work` | [be47910bd1b9fc80f31abddacbe6392f33903b5822799cc8adc91edf57a6fe71](https://stellar.expert/explorer/testnet/tx/be47910bd1b9fc80f31abddacbe6392f33903b5822799cc8adc91edf57a6fe71) |
| 2026-12-15 13:45:33 | `accept_work` | [0f559d2f8a72fff8e40e2bc9205a59cb500b799a48a7b9119a95c23da6e577bc](https://stellar.expert/explorer/testnet/tx/0f559d2f8a72fff8e40e2bc9205a59cb500b799a48a7b9119a95c23da6e577bc) |
| 2026-12-15 13:45:48 | `reject_work` | [38e2c068629d359f53acd7e548d58389d2dd809676a753a087bfe2525feace8e](https://stellar.expert/explorer/testnet/tx/38e2c068629d359f53acd7e548d58389d2dd809676a753a087bfe2525feace8e) |
| 2026-12-15 13:46:43 | `settle_child` | [733982a545fe21bc55b3c83b903ae8089eef0d6f4393294deb9a97ec9b9434a9](https://stellar.expert/explorer/testnet/tx/733982a545fe21bc55b3c83b903ae8089eef0d6f4393294deb9a97ec9b9434a9) |
| 2026-12-15 13:46:58 | `raise_dispute` | [21b8b0c4906d1064d2220456663eb06a87e7fad49830ee9c30d18d5a74e762f1](https://stellar.expert/explorer/testnet/tx/21b8b0c4906d1064d2220456663eb06a87e7fad49830ee9c30d18d5a74e762f1) |
| 2026-12-15 13:49:08 | `resolve_dispute` | [8112b3cf94555a9af227ec4d42db65093b6049daea4d8387f5ef22394c146017](https://stellar.expert/explorer/testnet/tx/8112b3cf94555a9af227ec4d42db65093b6049daea4d8387f5ef22394c146017) |
| 2026-12-15 13:50:08 | `settle_child` | [e0d0394f56398b3c52146a8074cc1e807f0a7b4a1a564ec51f8e7324711b25ef](https://stellar.expert/explorer/testnet/tx/e0d0394f56398b3c52146a8074cc1e807f0a7b4a1a564ec51f8e7324711b25ef) |
| 2026-12-15 14:16:13 | `refund_parent` | [efc84aefa867ab600126b78313733690039ef3b4af26d1040f41139678c098d3](https://stellar.expert/explorer/testnet/tx/efc84aefa867ab600126b78313733690039ef3b4af26d1040f41139678c098d3) |
| 2026-12-15 14:16:28 | `close_parent` | [03bf921941ddebbf517b3c3864505eaa94e86786b35db866755299f1b24de38b](https://stellar.expert/explorer/testnet/tx/03bf921941ddebbf517b3c3864505eaa94e86786b35db866755299f1b24de38b) |
| 2026-12-25 08:44:44 | `create_parent` | [67940abd3aed266230392a9a2f51d5db4a8846242fad146304642c46d4ff23b8](https://stellar.expert/explorer/testnet/tx/67940abd3aed266230392a9a2f51d5db4a8846242fad146304642c46d4ff23b8) |
| 2026-12-26 16:58:50 | `create_parent` | [d4a02c5e3d30992d405ab1825181e08131216e5a8681fb77b9b5c78b5fcdc6ba](https://stellar.expert/explorer/testnet/tx/d4a02c5e3d30992d405ab1825181e08131216e5a8681fb77b9b5c78b5fcdc6ba) |
| 2026-12-27 11:42:40 | `create_parent` | [b0f657e8eff11429f8205508547f32437ab7d093980d0d621cabc238f70d311b](https://stellar.expert/explorer/testnet/tx/b0f657e8eff11429f8205508547f32437ab7d093980d0d621cabc238f70d311b) |
| 2026-12-27 14:26:15 | `create_parent` | [9e57e8593dc13b12659fbd43d14220db18615b6ad69ce9c0227955ced752b559](https://stellar.expert/explorer/testnet/tx/9e57e8593dc13b12659fbd43d14220db18615b6ad69ce9c0227955ced752b559) |
| 2026-12-27 14:27:00 | `fund_parent` | [c2e62c96180288b1c1b0e08f5e151f3cc9afc9f7d9894a5f8c9517dd1a519f42](https://stellar.expert/explorer/testnet/tx/c2e62c96180288b1c1b0e08f5e151f3cc9afc9f7d9894a5f8c9517dd1a519f42) |
| 2026-12-27 21:04:05 | `create_parent` | [0f5cbc285c94eae7480e1ccb138e3ab41602a30a2b616bb021911f39acf5e872](https://stellar.expert/explorer/testnet/tx/0f5cbc285c94eae7480e1ccb138e3ab41602a30a2b616bb021911f39acf5e872) |
| 2026-12-28 08:16:56 | `create_parent` | [aead8ab6a7bfa355f65f9f513d1de2fd7e207ef61b2491f8516035a4fe6a711d](https://stellar.expert/explorer/testnet/tx/aead8ab6a7bfa355f65f9f513d1de2fd7e207ef61b2491f8516035a4fe6a711d) |
| 2026-12-28 08:17:31 | `fund_parent` | [4dd3e32962584dbeda11227441846c743ee94dbfd425cc520e69cf8abf637902](https://stellar.expert/explorer/testnet/tx/4dd3e32962584dbeda11227441846c743ee94dbfd425cc520e69cf8abf637902) |
| 2026-12-28 08:33:21 | `create_child` | [3b8daff2987448165266be4ca7c5fe4588644d8f0683b546d2a26edf99e7bd05](https://stellar.expert/explorer/testnet/tx/3b8daff2987448165266be4ca7c5fe4588644d8f0683b546d2a26edf99e7bd05) |
| 2026-12-28 08:35:56 | `cancel_child` | [7b7762aa6bea30d085324aee8a16f7b5a76a1704126e9fce10f6588e41547966](https://stellar.expert/explorer/testnet/tx/7b7762aa6bea30d085324aee8a16f7b5a76a1704126e9fce10f6588e41547966) |
| 2026-12-28 08:36:41 | `create_child` | [98941975df5dad07a684f33d32da8c7241a640266d260496372040f684c8e507](https://stellar.expert/explorer/testnet/tx/98941975df5dad07a684f33d32da8c7241a640266d260496372040f684c8e507) |
| 2026-12-28 08:47:56 | `cancel_child` | [77edf05352a235999ae874e3455acdb19a71c7093c7058d6748fa507d09416b0](https://stellar.expert/explorer/testnet/tx/77edf05352a235999ae874e3455acdb19a71c7093c7058d6748fa507d09416b0) |
| 2026-12-28 08:48:41 | `create_child` | [8ad487d5446a8950427f848adc71d9f4b54215b3f6f7375d5a3d355277c1989e](https://stellar.expert/explorer/testnet/tx/8ad487d5446a8950427f848adc71d9f4b54215b3f6f7375d5a3d355277c1989e) |
