// Publisher's multi-tenant public-client registration (no secret).
const pendingRegistration = {
    clientId: "b050689c-ad00-4d7d-b81e-2a2f2ac10f19",
};

// Disabled until real-tenant sign-in and consent are verified; the flag is for local verification only.
export const approvedIdentityRegistration: { clientId: string } | null =
    process.env.RADAR_VERIFY_MICROSOFT_SIGN_IN === "true"
        ? pendingRegistration
        : null;
