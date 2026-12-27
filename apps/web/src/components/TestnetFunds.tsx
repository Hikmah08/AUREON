"use client";

import { useRef, useState } from "react";
import {
  CheckCircle2,
  CircleDollarSign,
  Coins,
  ExternalLink,
  Info,
  Sparkles,
  Wallet,
} from "lucide-react";
import { useWallet } from "@/components/WalletProvider";
import { Button, CopyButton, Notice } from "@/components/ui";
import {
  EXPECTED_NETWORK,
  EXPLORER_BASE,
  USDC_CONTRACT_ID,
  XLM_CONTRACT_ID,
  shortAddress,
} from "@/lib/api";
import {
  CIRCLE_TESTNET_USDC_FAUCET_URL,
  CIRCLE_TESTNET_USDC_ISSUER,
  FRIENDBOT_FUNDING_AMOUNT,
  FRIENDBOT_URL,
  STELLAR_LAB_FUND_URL,
  STELLAR_TESTNET_WALLET_SETUP_DOCS_URL,
  buildFriendbotUrl,
  isCircleTestnetUsdcContract,
  requestFriendbotFunding,
  type FriendbotOutcome,
} from "@/lib/testnetFunding";

type FriendbotState =
  | { status: "idle" }
  | { status: "loading" }
  | FriendbotOutcome;

function networkLabel(network: string): string {
  return network.charAt(0) + network.slice(1).toLowerCase();
}

function CopyableAddress({
  label,
  value,
  type,
  copyLabel,
}: {
  label: string;
  value: string;
  type: "account" | "contract";
  copyLabel: string;
}) {
  return (
    <div className="inset min-w-0 p-3.5">
      <p className="text-xs text-ink-3">{label}</p>
      <div className="mt-1.5 flex items-start justify-between gap-2">
        <code className="min-w-0 break-all font-mono text-[11px] leading-relaxed text-ink">
          {value}
        </code>
        <span className="flex shrink-0 items-center gap-1.5 pt-0.5">
          <CopyButton value={value} label={copyLabel} />
          <a
            href={`${EXPLORER_BASE}/${type}/${value}`}
            target="_blank"
            rel="noopener noreferrer"
            aria-label="View on Stellar Explorer"
            className="text-ink-3 transition hover:text-info"
          >
            <ExternalLink className="h-3.5 w-3.5" />
          </a>
        </span>
      </div>
    </div>
  );
}

export function TestnetFunds() {
  const { address, walletName, network, networkMismatch, expectedNetwork } = useWallet();
  const [friendbot, setFriendbot] = useState<{
    address: string | null;
    state: FriendbotState;
  }>({ address: null, state: { status: "idle" } });
  const requestIdRef = useRef(0);

  const isTestnet = EXPECTED_NETWORK === "TESTNET";

  if (!isTestnet) {
    return (
      <section className="panel p-5 sm:p-6" aria-labelledby="testnet-funds-heading">
        <h2
          id="testnet-funds-heading"
          className="flex items-center gap-2 text-sm font-semibold text-ink"
        >
          <Coins className="h-4 w-4" />
          Get Testnet Funds
        </h2>
        <div className="mt-4">
          <Notice tone="warning" title="Stellar Testnet only">
            This deployment targets Stellar {networkLabel(EXPECTED_NETWORK)}. Friendbot and the
            Circle Testnet Faucet only fund Stellar Testnet accounts.
          </Notice>
        </div>
      </section>
    );
  }

  const friendbotState: FriendbotState =
    address !== null && friendbot.address === address
      ? friendbot.state
      : { status: "idle" };
  const requesting = friendbotState.status === "loading";
  const usdcSourceVerified = isCircleTestnetUsdcContract(USDC_CONTRACT_ID);

  async function handleFriendbot() {
    if (!address || requesting) return;
    const requestedAddress = address;
    const requestId = ++requestIdRef.current;
    setFriendbot({ address: requestedAddress, state: { status: "loading" } });
    const outcome = await requestFriendbotFunding(requestedAddress);
    if (requestIdRef.current !== requestId) return;
    setFriendbot({ address: requestedAddress, state: outcome });
  }

  return (
    <section className="panel p-5 sm:p-6" aria-labelledby="testnet-funds-heading">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2
            id="testnet-funds-heading"
            className="flex items-center gap-2 text-sm font-semibold text-ink"
          >
            <Coins className="h-4 w-4" />
            Get Testnet Funds
          </h2>
          <p className="mt-1 max-w-3xl text-xs leading-relaxed text-ink-3">
            Stellar Testnet assets have no real value. Test XLM pays network transaction fees and
            can fund XLM-denominated AUREON escrow orders; test USDC funds USDC-denominated escrow.
            Friendbot only distributes test XLM — it never supplies USDC.
          </p>
        </div>
        <span className="shrink-0 rounded-full bg-info-soft px-2.5 py-1 text-[11px] font-medium text-info">
          Stellar {networkLabel(EXPECTED_NETWORK)}
        </span>
      </div>

      {networkMismatch && (
        <div className="mt-4">
          <Notice tone="warning" title="Wallet network mismatch">
            Your wallet reports <strong className="font-mono">{network ?? "another network"}</strong>{" "}
            but AUREON targets <strong className="font-mono">{expectedNetwork}</strong>. Switch
            your wallet to {networkLabel(expectedNetwork)} before using Testnet funds.
          </Notice>
        </div>
      )}

      <div className="mt-4">
        {address ? (
          <CopyableAddress
            label={`Connected wallet address${walletName ? ` · ${walletName}` : ""}`}
            value={address}
            type="account"
            copyLabel="Copy wallet address"
          />
        ) : (
          <div className="inset flex flex-wrap items-center gap-2 p-3.5 text-xs leading-relaxed text-ink-3">
            <Wallet className="h-3.5 w-3.5 shrink-0" />
            <span>
              No wallet connected. Use{" "}
              <strong className="font-medium text-ink-2">Connect Wallet</strong> in the header to
              load your public address.
            </span>
          </div>
        )}
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <article
          className="inset flex min-w-0 flex-col p-4 sm:p-5"
          aria-labelledby="testnet-xlm-heading"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3
              id="testnet-xlm-heading"
              className="flex items-center gap-2 text-sm font-semibold text-ink"
            >
              <span className="flex h-7 w-7 items-center justify-center rounded-full bg-info-soft text-info">
                <Coins className="h-3.5 w-3.5" />
              </span>
              Test XLM
            </h3>
            <span className="rounded-full bg-info-soft px-2 py-0.5 text-[11px] font-medium text-info">
              Fees &amp; escrow
            </span>
          </div>

          <p className="mt-3 text-xs leading-relaxed text-ink-2">
            XLM is Stellar&apos;s native asset. Keep test XLM in the same wallet that signs AUREON
            transactions so it can pay Stellar network fees and the minimum account reserve when
            funding escrow, confirming agreements or settling work. XLM can also be selected as a
            Parent Order&apos;s escrow asset through the native Stellar Asset Contract.
          </p>

          <div className="mt-4">
            <CopyableAddress
              label="Configured XLM SAC contract"
              value={XLM_CONTRACT_ID}
              type="contract"
              copyLabel="Copy XLM SAC contract address"
            />
          </div>

          <div className="mt-4 flex flex-wrap items-center gap-2.5">
            <Button
              variant="primary"
              onClick={() => void handleFriendbot()}
              disabled={!address || requesting}
              loading={requesting}
              icon={<Sparkles className="h-3.5 w-3.5" />}
            >
              {requesting ? "Requesting test XLM…" : "Get test XLM from Friendbot"}
            </Button>
            <a
              href={address ? buildFriendbotUrl(address) : FRIENDBOT_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="link inline-flex items-center gap-1 text-xs"
            >
              Official Friendbot <ExternalLink className="h-3 w-3" />
            </a>
          </div>

          {!address && (
            <p className="mt-2 text-[11px] leading-relaxed text-ink-3">
              Connect a wallet in the header to request test XLM for your address.
            </p>
          )}

          {friendbotState.status === "loading" && address && (
            <p role="status" aria-live="polite" className="mt-3 text-xs text-ink-3">
              Contacting friendbot.stellar.org to fund {shortAddress(address, 6, 6)}…
            </p>
          )}

          {friendbotState.status === "success" && address && (
            <div role="status" aria-live="polite" className="mt-3">
              <Notice tone="success" title="Test XLM requested">
                Friendbot submitted a funding transaction that adds {FRIENDBOT_FUNDING_AMOUNT} test
                XLM to <span className="font-mono">{shortAddress(address)}</span>. It can take a
                few seconds to show in your wallet — refresh the wallet balance if needed.
                {friendbotState.hash && (
                  <>
                    {" "}
                    <a
                      href={`${EXPLORER_BASE}/tx/${friendbotState.hash}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 font-medium underline underline-offset-2"
                    >
                      View transaction <ExternalLink className="h-3 w-3" />
                    </a>
                  </>
                )}
              </Notice>
            </div>
          )}

          {friendbotState.status === "already-funded" && (
            <div role="status" aria-live="polite" className="mt-3">
              <Notice tone="warning" title="Already funded">
                Friendbot only creates and funds new Stellar Testnet accounts once. This address
                already has its starting test XLM — send XLM from another funded Testnet account
                if you need more for fees.
              </Notice>
            </div>
          )}

          {friendbotState.status === "error" && (
            <div role="alert" className="mt-3">
              <Notice tone="danger" title="Friendbot request failed">
                {friendbotState.message}{" "}
                <a
                  href={address ? buildFriendbotUrl(address) : FRIENDBOT_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 font-medium underline underline-offset-2"
                >
                  Open Friendbot directly <ExternalLink className="h-3 w-3" />
                </a>
              </Notice>
            </div>
          )}
        </article>

        <article
          className="inset flex min-w-0 flex-col p-4 sm:p-5"
          aria-labelledby="testnet-usdc-heading"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3
              id="testnet-usdc-heading"
              className="flex items-center gap-2 text-sm font-semibold text-ink"
            >
              <span className="flex h-7 w-7 items-center justify-center rounded-full bg-ok-soft text-ok">
                <CircleDollarSign className="h-3.5 w-3.5" />
              </span>
              Test USDC
            </h3>
            <span className="rounded-full bg-ok-soft px-2 py-0.5 text-[11px] font-medium text-ok">
              AUREON escrow option
            </span>
          </div>

          <p className="mt-3 text-xs leading-relaxed text-ink-2">
            USDC is a separate Stellar asset issued for Testnet by Circle. When USDC is selected,
            AUREON escrow budgets, provider payouts and refunds are denominated in test USDC; USDC
            does not pay network fees. Friendbot never supplies USDC.
          </p>

          <div className="mt-4">
            <CopyableAddress
              label="Configured USDC contract"
              value={USDC_CONTRACT_ID}
              type="contract"
              copyLabel="Copy USDC contract address"
            />
          </div>

          {usdcSourceVerified ? (
            <div className="mt-3 rounded-[14px] border border-line bg-canvas p-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="flex items-center gap-1.5 text-xs font-semibold text-ink">
                  <CheckCircle2 className="h-3.5 w-3.5 text-ok" />
                  Verified source
                </p>
                <span className="rounded-full bg-ok-soft px-2 py-0.5 text-[11px] font-medium text-ok">
                  Circle Testnet Faucet
                </span>
              </div>

              <ol className="mt-2 list-decimal space-y-1.5 pl-4 text-xs leading-relaxed text-ink-2">
                <li>
                  Add a Stellar Testnet USDC trustline in your wallet for Circle&apos;s issuer{" "}
                  <span className="inline-flex max-w-full flex-wrap items-center gap-1 align-middle">
                    <code className="break-all font-mono text-[11px] text-ink">
                      {CIRCLE_TESTNET_USDC_ISSUER}
                    </code>
                    <CopyButton
                      value={CIRCLE_TESTNET_USDC_ISSUER}
                      label="Copy USDC issuer address"
                    />
                  </span>
                  . You can also create the trustline on{" "}
                  <a
                    href={STELLAR_LAB_FUND_URL}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="link inline-flex items-center gap-1 font-medium"
                  >
                    Stellar Lab <ExternalLink className="h-3 w-3" />
                  </a>
                  .
                </li>
                <li>
                  Open{" "}
                  <a
                    href={CIRCLE_TESTNET_USDC_FAUCET_URL}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="link inline-flex items-center gap-1 font-medium"
                  >
                    Circle&apos;s Testnet Faucet <ExternalLink className="h-3 w-3" />
                  </a>
                  , select <strong className="font-medium text-ink">USDC</strong> and{" "}
                  <strong className="font-medium text-ink">Stellar Testnet</strong>, then paste
                  your connected wallet address.
                </li>
                <li>
                  Request the funds and wait for Circle&apos;s transaction to confirm. Test USDC
                  arrives in the wallet holding your test XLM.
                </li>
              </ol>

              <p className="mt-2 text-[11px] leading-relaxed text-ink-3">
                Stellar developer docs recommend Circle&apos;s faucet for Stellar Testnet USDC.{" "}
                <a
                  href={STELLAR_TESTNET_WALLET_SETUP_DOCS_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="link inline-flex items-center gap-1 font-medium"
                >
                  Setup guide <ExternalLink className="h-3 w-3" />
                </a>
              </p>
            </div>
          ) : (
            <div className="mt-3">
              <Notice tone="warning" title="Custom USDC contract">
                This deployment overrides AUREON&apos;s default Circle Testnet USDC contract. Use
                only a test USDC source you trust for this asset — Friendbot never supplies USDC.
              </Notice>
            </div>
          )}
        </article>
      </div>

      <p className="mt-4 flex items-start gap-2 text-[11px] leading-relaxed text-ink-3">
        <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
        <span>
          <strong className="font-medium text-ink-2">XLM vs USDC:</strong> XLM is the native network
          asset used for transaction fees and can also fund XLM-selected AUREON escrow. USDC is a
          separate issued test asset available for USDC-selected AUREON escrow. Each Parent Order
          uses one chosen asset and never combines XLM and USDC balances. Both are free Testnet
          assets with no real-world value, and Stellar periodically resets Testnet balances.
        </span>
      </p>
    </section>
  );
}
