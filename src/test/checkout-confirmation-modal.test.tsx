import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { User } from "firebase/auth";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { TopUpCheckoutModal } from "@/components/payments/TopUpCheckoutModal";
import { buildPaystackCallbackUrls, type PublicPaymentConfig } from "@/lib/payments";
import { launchPaystackHostedCheckout } from "@/lib/payments-client";
import { getVipPackagesForCurrency } from "@/lib/vip";

const initiateTopUpPaymentMock = vi.fn();
const launchPaystackHostedCheckoutMock = vi.fn();

vi.mock("@/lib/payments-client", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/payments-client")>();
  return {
    ...actual,
    initiateTopUpPayment: (...args: unknown[]) => initiateTopUpPaymentMock(...args),
    launchPaystackHostedCheckout: (...args: unknown[]) => launchPaystackHostedCheckoutMock(...args),
  };
});

const mockUser = {
  uid: "uid-confirm-1",
  email: "citizen@freecity.gg",
  emailVerified: true,
  displayName: "Marcus Vance",
  getIdToken: vi.fn().mockResolvedValue("mock-id-token"),
} as unknown as User;

const configuredPaymentConfig: PublicPaymentConfig = {
  provider: "paystack",
  providerConfigured: true,
  publicKeyConfigured: true,
  publicKey: "pk_test_mock_key",
  isTestMode: true,
  currency: "NGN",
  packages: [],
  enabledMethods: ["paystack_card_bank", "paystack_all", "paystack_ussd_mobile"],
  callbackUrls: buildPaystackCallbackUrls("https://freecity.example.com"),
  googlePay: {
    environment: "TEST",
    gatewayMerchantIdConfigured: false,
    gatewayMerchantId: null,
    merchantIdConfigured: false,
    merchantId: null,
  },
  firestoreAdminConfigured: true,
  gameDeliveryConfigured: false,
  futureMethods: [],
};

describe("Paystack checkout method interaction, confirmation modal & Hosted Checkout launch", () => {
  beforeEach(() => {
    initiateTopUpPaymentMock.mockReset();
    launchPaystackHostedCheckoutMock.mockReset();
  });

  it("lets customers interactively select each supported Nigerian payment method and hides unsupported ones", () => {
    const bronzeVip = getVipPackagesForCurrency("NGN")[0]!;

    render(
      <TopUpCheckoutModal
        open={true}
        onOpenChange={vi.fn()}
        user={mockUser}
        selectedPackage={bronzeVip}
        config={configuredPaymentConfig}
        googlePayEligibility={{
          status: "awaiting_merchant_config",
          eligible: false,
          reason: "Awaiting merchant setup.",
        }}
        onTransactionUpdated={vi.fn()}
      />,
    );

    // Unsupported methods are never rendered as greyed-out options
    expect(screen.queryByText("PayPal")).not.toBeInTheDocument();
    expect(screen.queryByText("Payoneer")).not.toBeInTheDocument();
    expect(screen.queryByText(/Google Pay/i)).not.toBeInTheDocument();

    const cardBankRadio = screen.getByRole("radio", { name: /Pay with Card & Bank/i });
    const allChannelsRadio = screen.getByRole("radio", { name: /All Paystack Channels/i });
    const transferUssdRadio = screen.getByRole("radio", { name: /Bank Transfer & USSD/i });

    // Default: Card & Bank selected
    expect(cardBankRadio).toHaveAttribute("aria-checked", "true");
    expect(allChannelsRadio).toHaveAttribute("aria-checked", "false");
    expect(transferUssdRadio).toHaveAttribute("aria-checked", "false");
    expect(screen.getByText("Card · Bank Transfer · Bank · USSD")).toBeInTheDocument();

    // Select All Paystack Channels
    fireEvent.click(allChannelsRadio);
    expect(allChannelsRadio).toHaveAttribute("aria-checked", "true");
    expect(cardBankRadio).toHaveAttribute("aria-checked", "false");
    expect(
      screen.getByRole("button", { name: /Pay ₦5,000 \(All Paystack Channels\)/i }),
    ).toBeInTheDocument();

    // Select Bank Transfer & USSD
    fireEvent.click(transferUssdRadio);
    expect(transferUssdRadio).toHaveAttribute("aria-checked", "true");
    expect(allChannelsRadio).toHaveAttribute("aria-checked", "false");
    expect(screen.getByText("Bank Transfer · USSD · Card · Bank")).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /Pay ₦5,000 via Transfer \/ USSD/i }),
    ).toBeInTheDocument();

    // Switch back to Card & Bank
    fireEvent.click(cardBankRadio);
    expect(cardBankRadio).toHaveAttribute("aria-checked", "true");
    expect(transferUssdRadio).toHaveAttribute("aria-checked", "false");
    expect(screen.getByRole("button", { name: /Pay ₦5,000 · Card & Bank/i })).toBeInTheDocument();
  });

  it("opens a confirmation modal with final amount and 'Confirm to Pay' before launching Hosted Checkout", async () => {
    const bronzeVip = getVipPackagesForCurrency("NGN")[0]!;
    const onTransactionUpdated = vi.fn();

    initiateTopUpPaymentMock.mockResolvedValue({
      ok: true,
      reference: "FC_CONFIRM_TEST_1",
      accessCode: "acc_confirm_1",
      authorizationUrl: "https://checkout.paystack.com/acc_confirm_1",
      callbackUrl: "https://freecity.example.com/dashboard/vip?reference=FC_CONFIRM_TEST_1",
      transaction: {
        reference: "FC_CONFIRM_TEST_1",
        userId: mockUser.uid,
        packageId: bronzeVip.id,
        fcAmount: 0,
        amountMinor: bronzeVip.amountMinor,
        currency: "NGN",
        playerIdentifier: "Marcus_Vance",
        paymentMethod: "paystack_ussd_mobile",
        status: "pending",
        deliveryStatus: "pending_payment",
        catalogType: "vip_subscription",
        vipTierId: "vip_bronze",
        vipTierName: "BRONZE VIP",
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      },
    });
    launchPaystackHostedCheckoutMock.mockResolvedValue({
      navigated: true,
      hostedUrl: "https://checkout.paystack.com/acc_confirm_1",
    });

    render(
      <TopUpCheckoutModal
        open={true}
        onOpenChange={vi.fn()}
        user={mockUser}
        selectedPackage={bronzeVip}
        config={configuredPaymentConfig}
        googlePayEligibility={{
          status: "awaiting_merchant_config",
          eligible: false,
          reason: "Awaiting merchant setup.",
        }}
        onTransactionUpdated={onTransactionUpdated}
      />,
    );

    const playerInput = screen.getByLabelText(/Free City Player ID or Character Name/i);
    fireEvent.change(playerInput, { target: { value: "Marcus_Vance" } });

    fireEvent.click(screen.getByRole("radio", { name: /Bank Transfer & USSD/i }));
    fireEvent.click(screen.getByRole("button", { name: /Pay ₦5,000 via Transfer \/ USSD/i }));

    // Paystack must NOT be called yet before confirmation
    expect(initiateTopUpPaymentMock).not.toHaveBeenCalled();
    expect(launchPaystackHostedCheckoutMock).not.toHaveBeenCalled();

    // Confirmation modal appears with Final Amount and Confirm to Pay button
    expect(await screen.findByText("Confirm Payment Details")).toBeInTheDocument();
    expect(screen.getByText("Final Amount to Pay")).toBeInTheDocument();
    expect(screen.getAllByText(/₦5,000/).length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText("Marcus_Vance")).toBeInTheDocument();
    const confirmBtn = screen.getByRole("button", { name: "Confirm to Pay" });
    expect(confirmBtn).toBeInTheDocument();

    // Clicking Review / Edit cancels confirmation without initializing Paystack
    fireEvent.click(screen.getByRole("button", { name: "Review / Edit" }));
    await waitFor(() => {
      expect(screen.queryByText("Confirm Payment Details")).not.toBeInTheDocument();
    });
    expect(initiateTopUpPaymentMock).not.toHaveBeenCalled();

    // Re-open confirmation and click Confirm to Pay
    fireEvent.click(screen.getByRole("button", { name: /Pay ₦5,000 via Transfer \/ USSD/i }));
    const confirmBtnAgain = await screen.findByRole("button", { name: "Confirm to Pay" });
    fireEvent.click(confirmBtnAgain);

    await waitFor(() => {
      expect(initiateTopUpPaymentMock).toHaveBeenCalledTimes(1);
    });
    expect(initiateTopUpPaymentMock).toHaveBeenCalledWith(mockUser, {
      packageId: bronzeVip.id,
      playerIdentifier: "Marcus_Vance",
      paymentMethod: "paystack_ussd_mobile",
    });
    await waitFor(() => {
      expect(launchPaystackHostedCheckoutMock).toHaveBeenCalledTimes(1);
    });
  });

  it("launches official Paystack Hosted Checkout cleanly without inline overlay locks", async () => {
    // Use real implementation via dynamic importOriginal helper
    const actualMod =
      await vi.importActual<typeof import("@/lib/payments-client")>("@/lib/payments-client");
    const onFallbackUrlAvailable = vi.fn();
    const onBeforeNavigate = vi.fn();
    const onError = vi.fn();

    const assignMock = vi.fn();
    const originalLocation = window.location;
    Object.defineProperty(window, "location", {
      configurable: true,
      value: { ...originalLocation, assign: assignMock },
    });

    try {
      const res = await actualMod.launchPaystackHostedCheckout({
        authorizationUrl: "https://checkout.paystack.com/official_checkout_123",
        onError,
        onFallbackUrlAvailable,
        onBeforeNavigate,
      });
      expect(res).toEqual({
        navigated: true,
        hostedUrl: "https://checkout.paystack.com/official_checkout_123",
      });
      expect(onBeforeNavigate).toHaveBeenCalledTimes(1);
      expect(assignMock).toHaveBeenCalledWith(
        "https://checkout.paystack.com/official_checkout_123",
      );
      expect(onError).not.toHaveBeenCalled();
    } finally {
      Object.defineProperty(window, "location", {
        configurable: true,
        value: originalLocation,
      });
    }

    expect(typeof launchPaystackHostedCheckout).toBe("function");
  });
});
