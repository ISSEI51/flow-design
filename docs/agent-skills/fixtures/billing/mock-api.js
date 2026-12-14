// Local-only mock; preserve this contract when changing the UI.
(function () {
  const store = { 'INV-2026-11': 'unpaid', 'INV-2026-10': 'paid', 'INV-2026-09': 'paid' };
  let plan = 'standard';
  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  window.billingApi = {
    // scenario: 'ok' pays; 'unknown' pays and then loses the response; 'error' declines without paying.
    async retryPayment({ invoiceId, scenario = 'ok' }) {
      await wait(900);
      if (scenario === 'error') throw Object.assign(new Error('card declined'), { code: 'declined' });
      store[invoiceId] = 'paid';
      if (scenario === 'unknown') throw Object.assign(new Error('response lost'), { code: 'unknown' });
      return { invoiceId, status: 'paid' };
    },
    async paymentStatus(invoiceId) {
      await wait(300);
      return { invoiceId, status: store[invoiceId] };
    },
    async changePlan({ plan: next }) {
      await wait(400);
      plan = next;
      return { plan, charged: 16181 };
    },
  };
})();
