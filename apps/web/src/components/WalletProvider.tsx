"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  api,
  EXPECTED_NETWORK,
  EXPECTED_NETWORK_PASSPHRASE,
  setApiAuthToken,
  setApiUnauthorizedHandler,
} from "@/lib/api";
import type { AssetCode, PreparedTransaction, SubmittedTransactionResult } from "@/lib/types";
import {
  DEFAULT_WALLET_ID,
  connectWalletWithKit,
  disconnectWalletKit,
  formatWalletError,
  getStoredWalletId,
  getWalletNetwork,
  isUnsupportedSignMessageError,
  signWalletMessage,
  signWalletTransaction,
  storeWalletId,
  walletDisplayName,
} from "@/lib/walletKit";

export interface TxReviewState {
  prepared: PreparedTransaction;
  title: string;
  description: string;
  parentId?: number;
  childId?: number;
  amountStroops?: string;
  amountDisplay?: string;
  assetCode?: AssetCode;
  assetTokenAddress?: string;
  recipientAddress?: string;
  onSuccess?: (result: SubmittedTransactionResult) => void;
}

export type WalletSessionState =
  | "disconnected"
  | "unauthenticated"
  | "authenticated"
  | "expired";

interface WalletContextValue {
  isInstalled: boolean;
  address: string | null;
  network: string | null;
  networkPassphrase: string | null;
  networkMismatch: boolean;
  expectedNetwork: string;
  connecting: boolean;
  walletError: string | null;
  clearWalletError: () => void;
  authToken: string | null;
  sessionExpiresAt: string | null;
  sessionState: WalletSessionState;
  authenticating: boolean;
  txReview: TxReviewState | null;
  txSubmitting: boolean;
  lastTxResult: SubmittedTransactionResult | null;
  isTrackingTx: boolean;
  accountEpoch: number;
  walletId: string | null;
  walletName: string | null;
  connectWallet: (walletId: string) => Promise<string | null>;
  connect: () => Promise<string | null>;
  disconnect: () => void;
  signOut: () => void;
  authenticate: () => Promise<string | null>;
  ensureAuth: () => Promise<string | null>;
  openTxReview: (review: TxReviewState) => void;
  closeTxReview: () => void;
  confirmAndSignTx: () => Promise<void>;
  trackTransaction: (hash: string) => Promise<void>;
  clearLastTxResult: () => void;
}

const WalletContext = createContext<WalletContextValue | null>(null);

const STORAGE_ADDRESS_KEY = "aureon.wallet.address";
const STORAGE_TOKEN_KEY = "aureon.auth.token";
const STORAGE_TOKEN_EXPIRY_KEY = "aureon.auth.expiresAt";

function networksCompatible(walletNetwork: string | null, expected: string): boolean {
  if (!walletNetwork) return true;
  const normalize = (value: string) => {
    const upper = value.trim().toUpperCase();
    if (upper === "PUBLIC" || upper === "PUBLIC GLOBAL") return "MAINNET";
    if (upper === "TEST") return "TESTNET";
    return upper;
  };
  return normalize(walletNetwork) === normalize(expected);
}

function isTokenExpired(expiresAt: string | null): boolean {
  if (!expiresAt) return false;
  const ms = new Date(expiresAt).getTime();
  if (!Number.isFinite(ms)) return false;
  return Date.now() >= ms - 5_000;
}

export function WalletProvider({ children }: { children: ReactNode }) {
  const [isInstalled, setIsInstalled] = useState(false);
  const [address, setAddress] = useState<string | null>(null);
  const [network, setNetwork] = useState<string | null>(null);
  const [networkPassphrase, setNetworkPassphrase] = useState<string | null>(null);
  const [connecting, setConnecting] = useState(false);
  const [walletError, setWalletError] = useState<string | null>(null);
  const [authToken, setAuthToken] = useState<string | null>(null);
  const [sessionExpiresAt, setSessionExpiresAt] = useState<string | null>(null);
  const [sessionExpired, setSessionExpired] = useState(false);
  const [authenticating, setAuthenticating] = useState(false);
  const [txReview, setTxReview] = useState<TxReviewState | null>(null);
  const [txSubmitting, setTxSubmitting] = useState(false);
  const [lastTxResult, setLastTxResult] = useState<SubmittedTransactionResult | null>(null);
  const [isTrackingTx, setIsTrackingTx] = useState(false);
  const [accountEpoch, setAccountEpoch] = useState(0);
  const [walletId, setWalletId] = useState<string | null>(null);

  const addressRef = useRef<string | null>(null);
  const walletIdRef = useRef<string | null>(null);
  const networkPassphraseRef = useRef<string | null>(null);

  useEffect(() => {
    addressRef.current = address;
  }, [address]);

  useEffect(() => {
    walletIdRef.current = walletId;
  }, [walletId]);

  useEffect(() => {
    networkPassphraseRef.current = networkPassphrase;
  }, [networkPassphrase]);

  const applyToken = useCallback((token: string | null, expiresAt: string | null) => {
    setAuthToken(token);
    setSessionExpiresAt(expiresAt);
    setApiAuthToken(token);
    if (token && expiresAt) {
      window.localStorage.setItem(STORAGE_TOKEN_KEY, token);
      window.localStorage.setItem(STORAGE_TOKEN_EXPIRY_KEY, expiresAt);
    } else {
      window.localStorage.removeItem(STORAGE_TOKEN_KEY);
      window.localStorage.removeItem(STORAGE_TOKEN_EXPIRY_KEY);
    }
  }, []);

  /* Token expiry watcher */
  useEffect(() => {
    if (!authToken || !sessionExpiresAt) return;
    const remaining = new Date(sessionExpiresAt).getTime() - Date.now();
    const timer = setTimeout(
      () => {
        applyToken(null, null);
        setSessionExpired(true);
        setTxReview(null);
        setLastTxResult(null);
        setIsTrackingTx(false);
        setAccountEpoch((epoch) => epoch + 1);
      },
      Math.max(0, Math.min(remaining + 100, 2_147_483_000)),
    );
    return () => clearTimeout(timer);
  }, [authToken, sessionExpiresAt, applyToken]);

  /* Global 401 handler */
  useEffect(() => {
    setApiUnauthorizedHandler(() => {
      setAuthToken(null);
      setSessionExpiresAt(null);
      setApiAuthToken(null);
      window.localStorage.removeItem(STORAGE_TOKEN_KEY);
      window.localStorage.removeItem(STORAGE_TOKEN_EXPIRY_KEY);
      setSessionExpired(true);
      setTxReview(null);
      setLastTxResult(null);
      setIsTrackingTx(false);
      setAccountEpoch((epoch) => epoch + 1);
    });
    return () => setApiUnauthorizedHandler(null);
  }, []);

  /* Restore saved session + wallet preference */
  useEffect(() => {
    let active = true;
    async function restore() {
      try {
        const savedToken = window.localStorage.getItem(STORAGE_TOKEN_KEY);
        const savedExpiry = window.localStorage.getItem(STORAGE_TOKEN_EXPIRY_KEY);
        if (savedToken && !isTokenExpired(savedExpiry)) {
          setAuthToken(savedToken);
          setSessionExpiresAt(savedExpiry);
          setApiAuthToken(savedToken);
        } else if (savedToken) {
          window.localStorage.removeItem(STORAGE_TOKEN_KEY);
          window.localStorage.removeItem(STORAGE_TOKEN_EXPIRY_KEY);
        }

        const savedWalletId = getStoredWalletId();
        setWalletId(savedWalletId);
        const savedAddr = window.localStorage.getItem(STORAGE_ADDRESS_KEY);
        if (savedAddr) {
          setAddress(savedAddr);
          addressRef.current = savedAddr;
          const net = await getWalletNetwork(savedWalletId);
          if (active && net.network) {
            setNetwork(net.network);
            if (net.networkPassphrase) setNetworkPassphrase(net.networkPassphrase);
            setIsInstalled(true);
          }
        }
      } catch {
        // Ignore storage or wallet detection errors during restore.
      }
    }
    void restore();
    return () => {
      active = false;
    };
  }, []);

  const connectWallet = useCallback(
    async (selectedWalletId: string): Promise<string | null> => {
      setConnecting(true);
      setWalletError(null);
      try {
        const result = await connectWalletWithKit(selectedWalletId);
        setAddress(result.address);
        addressRef.current = result.address;
        setWalletId(result.walletId);
        walletIdRef.current = result.walletId;
        setNetwork(result.network);
        setNetworkPassphrase(result.networkPassphrase);
        networkPassphraseRef.current = result.networkPassphrase;
        setIsInstalled(true);
        storeWalletId(result.walletId);
        window.localStorage.setItem(STORAGE_ADDRESS_KEY, result.address);
        // Switching wallets must never reuse a session or cached order data from another account.
        applyToken(null, null);
        setSessionExpired(false);
        setTxReview(null);
        setLastTxResult(null);
        setTxSubmitting(false);
        setIsTrackingTx(false);
        setAccountEpoch((epoch) => epoch + 1);
        return result.address;
      } catch (error) {
        setWalletError(formatWalletError(error));
        return null;
      } finally {
        setConnecting(false);
      }
    },
    [applyToken],
  );

  const connect = useCallback(async (): Promise<string | null> => {
    const targetId = walletIdRef.current ?? getStoredWalletId() ?? DEFAULT_WALLET_ID;
    return connectWallet(targetId);
  }, [connectWallet]);

  const disconnect = useCallback(() => {
    void disconnectWalletKit();
    setAddress(null);
    addressRef.current = null;
    setNetwork(null);
    setNetworkPassphrase(null);
    networkPassphraseRef.current = null;
    setWalletError(null);
    setSessionExpired(false);
    applyToken(null, null);
    setTxReview(null);
    setLastTxResult(null);
    setTxSubmitting(false);
    setIsTrackingTx(false);
    setAccountEpoch((epoch) => epoch + 1);
    window.localStorage.removeItem(STORAGE_ADDRESS_KEY);
  }, [applyToken]);

  const signOut = useCallback(() => {
    applyToken(null, null);
    setSessionExpired(false);
    setTxReview(null);
    setLastTxResult(null);
    setIsTrackingTx(false);
    setAccountEpoch((epoch) => epoch + 1);
  }, [applyToken]);

  const authenticate = useCallback(async (): Promise<string | null> => {
    const walletAddress = addressRef.current;
    if (!walletAddress) {
      setWalletError("Connect a Stellar wallet before authenticating.");
      return null;
    }
    const activeWalletId = walletIdRef.current ?? getStoredWalletId();
    const passphrase = networkPassphraseRef.current ?? EXPECTED_NETWORK_PASSPHRASE;
    setAuthenticating(true);
    setWalletError(null);
    try {
      const challenge = await api.getAuthChallenge(walletAddress);
      try {
        const signature = await signWalletMessage({
          walletId: activeWalletId,
          message: challenge.message,
          address: walletAddress,
          networkPassphrase: passphrase,
        });
        if (!signature) {
          throw new Error("Wallet returned an unreadable signature.");
        }
        const verified = await api.verifyAuthChallenge({
          walletAddress,
          nonce: challenge.nonce,
          signature,
        });
        applyToken(verified.token, verified.expiresAt);
        setSessionExpired(false);
        return verified.token;
      } catch (signError) {
        // Wallets such as Albedo and Rabet cannot sign arbitrary messages.
        // They authenticate by signing a zero-value challenge transaction instead.
        if (!isUnsupportedSignMessageError(signError) || !challenge.transactionXdr) {
          throw signError;
        }
        const signedTxXdr = await signWalletTransaction({
          walletId: activeWalletId,
          xdr: challenge.transactionXdr,
          address: walletAddress,
          networkPassphrase: passphrase,
        });
        const verified = await api.verifyAuthChallenge({
          walletAddress,
          nonce: challenge.nonce,
          signedXdr: signedTxXdr,
        });
        applyToken(verified.token, verified.expiresAt);
        setSessionExpired(false);
        return verified.token;
      }
    } catch (error) {
      setWalletError(formatWalletError(error));
      return null;
    } finally {
      setAuthenticating(false);
    }
  }, [applyToken]);

  const ensureAuth = useCallback(async (): Promise<string | null> => {
    let walletAddress = addressRef.current;
    if (!walletAddress) {
      walletAddress = await connect();
      if (!walletAddress) return null;
    }
    if (authToken && !isTokenExpired(sessionExpiresAt)) {
      return authToken;
    }
    return authenticate();
  }, [authToken, sessionExpiresAt, connect, authenticate]);

  const openTxReview = useCallback((review: TxReviewState) => {
    setWalletError(null);
    setLastTxResult(null);
    setTxReview(review);
  }, []);

  const closeTxReview = useCallback(() => {
    if (!txSubmitting) {
      setTxReview(null);
    }
  }, [txSubmitting]);

  const trackTransaction = useCallback(async (hash: string) => {
    setIsTrackingTx(true);
    try {
      for (let attempt = 0; attempt < 10; attempt++) {
        const status = await api.getTransactionStatus(hash).catch(() => null);
        if (status) {
          setLastTxResult((prev) => (prev && prev.hash === hash ? { ...prev, ...status } : prev));
          if (status.status !== "PENDING") return;
        }
        await new Promise((resolve) => setTimeout(resolve, 2000));
      }
    } finally {
      setIsTrackingTx(false);
    }
  }, []);

  const confirmAndSignTx = useCallback(async () => {
    if (!txReview) return;
    setTxSubmitting(true);
    setWalletError(null);
    try {
      if (addressRef.current !== txReview.prepared.sourceAccount) {
        throw new Error("Connect and authenticate the wallet that prepared this transaction.");
      }
      const token = await ensureAuth();
      if (!token || addressRef.current !== txReview.prepared.sourceAccount) {
        throw new Error("Wallet authentication is required to submit this transaction.");
      }
      const activeWalletId = walletIdRef.current ?? getStoredWalletId();
      const signedTxXdr = await signWalletTransaction({
        walletId: activeWalletId,
        xdr: txReview.prepared.xdr,
        address: txReview.prepared.sourceAccount,
        networkPassphrase: txReview.prepared.networkPassphrase,
      });

      const assetCode = txReview.assetCode ?? txReview.prepared.assetCode;
      const assetTokenAddress =
        txReview.assetTokenAddress ?? txReview.prepared.assetTokenAddress;
      let assetIntent:
        | {
            nonce: string;
            expiresAt: string;
            signature?: string;
            signedChallengeXdr?: string;
          }
        | undefined;
      if (txReview.prepared.operation === "create_parent") {
        if (!assetCode || !assetTokenAddress) {
          throw new Error("Parent Order asset selection is missing.");
        }
        const challenge = await api.createParentAssetIntent({
          signedXdr: signedTxXdr,
          assetCode,
          assetTokenAddress,
        });
        try {
          const signature = await signWalletMessage({
            walletId: activeWalletId,
            message: challenge.message,
            address: txReview.prepared.sourceAccount,
            networkPassphrase: txReview.prepared.networkPassphrase,
          });
          assetIntent = {
            nonce: challenge.nonce,
            expiresAt: challenge.expiresAt,
            signature,
          };
        } catch (signError) {
          if (!isUnsupportedSignMessageError(signError)) {
            throw signError;
          }
          const signedChallengeXdr = await signWalletTransaction({
            walletId: activeWalletId,
            xdr: challenge.challengeXdr,
            address: txReview.prepared.sourceAccount,
            networkPassphrase: txReview.prepared.networkPassphrase,
          });
          assetIntent = {
            nonce: challenge.nonce,
            expiresAt: challenge.expiresAt,
            signedChallengeXdr,
          };
        }
      }
      const submitted = await api.submitSignedTx({
        signedXdr: signedTxXdr,
        operation: txReview.prepared.operation,
        ...(txReview.parentId !== undefined ? { parentId: txReview.parentId } : {}),
        ...(txReview.childId !== undefined ? { childId: txReview.childId } : {}),
        senderAddress: txReview.prepared.sourceAccount,
        ...(txReview.recipientAddress ? { recipientAddress: txReview.recipientAddress } : {}),
        ...(txReview.amountStroops ? { amountStroops: txReview.amountStroops } : {}),
        ...(assetCode ? { assetCode } : {}),
        ...(assetTokenAddress ? { assetTokenAddress } : {}),
        ...(assetIntent ? { assetIntent } : {}),
        ...(txReview.prepared.disputeReason
          ? { disputeReason: txReview.prepared.disputeReason }
          : {}),
        ...(txReview.prepared.disputeEvidenceRefs
          ? { disputeEvidenceRefs: txReview.prepared.disputeEvidenceRefs }
          : {}),
      });

      const confirmedResult: SubmittedTransactionResult = {
        ...submitted,
        ...(assetCode ? { assetCode } : {}),
        ...(txReview.amountDisplay ? { amountDisplay: txReview.amountDisplay } : {}),
      };
      setLastTxResult(confirmedResult);
      if (confirmedResult.status === "SUCCESS" && txReview.onSuccess) {
        txReview.onSuccess(confirmedResult);
      }
      setTxReview(null);
      if (confirmedResult.status === "PENDING") {
        void trackTransaction(confirmedResult.hash);
      }
    } catch (error) {
      setWalletError(formatWalletError(error));
    } finally {
      setTxSubmitting(false);
    }
  }, [txReview, trackTransaction, ensureAuth]);

  const clearLastTxResult = useCallback(() => {
    setLastTxResult(null);
  }, []);

  const clearWalletError = useCallback(() => setWalletError(null), []);

  const networkMismatch = useMemo(
    () => !networksCompatible(network, EXPECTED_NETWORK),
    [network],
  );

  const walletName = walletId ? walletDisplayName(walletId) : null;

  const sessionState: WalletSessionState = useMemo(() => {
    if (!address) return "disconnected";
    if (authToken && !isTokenExpired(sessionExpiresAt)) return "authenticated";
    if (sessionExpired) return "expired";
    return "unauthenticated";
  }, [address, authToken, sessionExpiresAt, sessionExpired]);

  return (
    <WalletContext.Provider
      value={{
        isInstalled,
        address,
        network,
        networkPassphrase,
        networkMismatch,
        expectedNetwork: EXPECTED_NETWORK,
        connecting,
        walletError,
        clearWalletError,
        authToken,
        sessionExpiresAt,
        sessionState,
        authenticating,
        txReview,
        txSubmitting,
        lastTxResult,
        isTrackingTx,
        accountEpoch,
        walletId,
        walletName,
        connectWallet,
        connect,
        disconnect,
        signOut,
        authenticate,
        ensureAuth,
        openTxReview,
        closeTxReview,
        confirmAndSignTx,
        trackTransaction,
        clearLastTxResult,
      }}
    >
      {children}
    </WalletContext.Provider>
  );
}

export function useWallet() {
  const ctx = useContext(WalletContext);
  if (!ctx) {
    throw new Error("useWallet must be used inside WalletProvider.");
  }
  return ctx;
}
