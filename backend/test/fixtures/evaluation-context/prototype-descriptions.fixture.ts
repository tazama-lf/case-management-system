// SPDX-License-Identifier: Apache-2.0

/**
 * Sanitized presentation expectations from the CMS #408 HTML prototype:
 * https://github.com/tazama-lf/case-management-system/issues/408
 * Source SHA-256: b62ffc041ed42825f7ef1c037de3025597c53365e909bc8132612e03e928dcdc
 *
 * Retained for future metadata-mapping tests. These descriptions are not
 * authoritative configuration metadata or proof of historical accuracy.
 * Null outcomes mean no prototype explanation; runtime reasons remain in the
 * evaluation fixture. Outcomes do not establish bands or expression alternatives.
 * The typology description comes from presentation text, not evaluation data.
 */
export const cms408PrototypeDescriptions = {
  source: 'prototype',
  historicalAccuracy: 'unverified',
  typology: {
    id: 'typology-processor@1.0.0',
    cfg: '000@1.0.0',
    description: 'Complete rule coverage',
  },
  rules: [
    {
      id: '007@1.0.0',
      cfg: '1.0.0',
      description: 'Outgoing transfer similarity - descriptions',
      outcome: {
        subRuleRef: '.03',
        text: 'Significantly different descriptions for consecutive successful transactions',
      },
    },
    {
      id: '044@1.0.0',
      cfg: '1.0.0',
      description: 'Successful transactions from the debtor, including the new transaction',
      outcome: {
        subRuleRef: '.04',
        text: 'To date, more than two successful payments have been made from debtor account',
      },
    },
    {
      id: '030@1.0.0',
      cfg: '1.0.0',
      description: 'Transfer to unfamiliar creditor account - debtor',
      outcome: {
        subRuleRef: '.03',
        text: 'Third or more successful payment from this debtor to creditor account',
      },
    },
    {
      id: '074@1.0.0',
      cfg: '1.0.0',
      description: 'Distance over time from last transaction location - debtor',
      outcome: null,
    },
    {
      id: '048@1.0.0',
      cfg: '1.0.0',
      description: 'Large transaction amount vs history - debtor',
      outcome: {
        subRuleRef: '.03',
        text: 'The amount of the outgoing transaction shows a significant increase for the debtor',
      },
    },
    {
      id: '018@1.0.0',
      cfg: '1.0.0',
      description: 'Exceptionally large outgoing transfer - debtor',
      outcome: {
        subRuleRef: '.02',
        text: 'Exceptionally large outgoing transfer detected',
      },
    },
    {
      id: '091@1.0.0',
      cfg: '1.0.0',
      description: 'Transaction amount vs regulatory threshold',
      outcome: {
        subRuleRef: '.01',
        text: 'Transaction amount within regulatory limits',
      },
    },
    {
      id: '027@1.0.0',
      cfg: '1.0.0',
      description: 'Commissioned transaction mirroring - debtor',
      outcome: {
        subRuleRef: '.x01',
        text: 'Insufficient transaction history',
      },
    },
    {
      id: '003@1.0.0',
      cfg: '1.0.0',
      description: 'Account dormancy - creditor',
      outcome: {
        subRuleRef: '.01',
        text: 'Creditor account not dormant in the last 3 months',
      },
    },
    {
      id: '016@1.0.0',
      cfg: '1.0.0',
      description: 'Transaction convergence - creditor',
      outcome: {
        subRuleRef: '.02',
        text: 'Transaction convergence detected on creditor account',
      },
    },
    {
      id: '083@1.0.0',
      cfg: '1.0.0',
      description: 'Multiple accounts associated with a debtor',
      outcome: {
        subRuleRef: '.01',
        text: 'Debtor has only one account',
      },
    },
    {
      id: '010@1.0.0',
      cfg: '1.0.0',
      description: 'Increased account activity: volume - debtor',
      outcome: {
        subRuleRef: '.01',
        text: 'The volume of recent outgoing transactions is within acceptable limits for the debtor',
      },
    },
    {
      id: '020@1.0.0',
      cfg: '1.0.0',
      description: 'Large transaction amount vs history - creditor',
      outcome: {
        subRuleRef: '.03',
        text: 'The amount of the incoming transaction shows a significant increase for the creditor',
      },
    },
    {
      id: '054@1.0.0',
      cfg: '1.0.0',
      description: "Synthetic data check - Benford's Law - debtor",
      outcome: {
        subRuleRef: '.x01',
        text: 'At least 50 historical transactions required',
      },
    },
    {
      id: '075@1.0.0',
      cfg: '1.0.0',
      description: 'Distance from habitual locations - debtor',
      outcome: null,
    },
    {
      id: '017@1.0.0',
      cfg: '1.0.0',
      description: 'Transaction divergence - debtor',
      outcome: {
        subRuleRef: '.02',
        text: 'Transaction divergence detected on source account',
      },
    },
    {
      id: '024@1.0.0',
      cfg: '1.0.0',
      description: 'Non-commissioned transaction mirroring - creditor',
      outcome: {
        subRuleRef: '.x01',
        text: 'Insufficient transaction history',
      },
    },
    {
      id: '026@1.0.0',
      cfg: '1.0.0',
      description: 'Commissioned transaction mirroring - creditor',
      outcome: {
        subRuleRef: '.x01',
        text: 'Insufficient transaction history',
      },
    },
    {
      id: '021@1.0.0',
      cfg: '1.0.0',
      description: 'A large number of similar transaction amounts - creditor',
      outcome: {
        subRuleRef: '.01',
        text: 'The creditor has received an insignificant number of transactions with the same amount in the last 24 hours',
      },
    },
    {
      id: '045@1.0.0',
      cfg: '1.0.0',
      description: 'Successful transactions to the creditor, including the new transaction',
      outcome: {
        subRuleRef: '.04',
        text: 'To date, more than two successful payments have been made to creditor account',
      },
    },
    {
      id: '006@1.0.0',
      cfg: '1.0.0',
      description: 'Outgoing transfer similarity - amounts',
      outcome: {
        subRuleRef: '.01',
        text: 'No similar amounts detected in the most recent transactions from the debtor',
      },
    },
    {
      id: '076@1.0.0',
      cfg: '1.0.0',
      description: 'Time since last transaction - debtor',
      outcome: {
        subRuleRef: '.01',
        text: 'Suspiciously quick follow-up transaction',
      },
    },
    {
      id: '002@1.0.0',
      cfg: '1.0.0',
      description: 'Transaction convergence - debtor',
      outcome: {
        subRuleRef: '.01',
        text: 'No transaction convergence detected on debtor account',
      },
    },
    {
      id: '090@1.0.0',
      cfg: '1.0.0',
      description: 'Upstream transaction divergence - debtor',
      outcome: {
        subRuleRef: '.01',
        text: 'Upstream transaction divergence within acceptable limits',
      },
    },
    {
      id: '004@1.0.0',
      cfg: '1.0.0',
      description: 'Account dormancy - debtor',
      outcome: {
        subRuleRef: '.01',
        text: 'Debtor account not dormant in the last 3 months',
      },
    },
    {
      id: '025@1.0.0',
      cfg: '1.0.0',
      description: 'Non-commissioned transaction mirroring - debtor',
      outcome: {
        subRuleRef: '.x01',
        text: 'Insufficient transaction history',
      },
    },
    {
      id: '078@1.0.0',
      cfg: '1.0.0',
      description: 'Transaction type',
      outcome: {
        subRuleRef: '.02',
        text: 'The transaction is identified as a merchant payment',
      },
    },
    {
      id: '008@1.0.0',
      cfg: '1.0.0',
      description: 'Outgoing transfer similarity - creditor',
      outcome: {
        subRuleRef: '.03',
        text: 'Three or more recent transactions to the same creditor account',
      },
    },
    {
      id: '063@1.0.0',
      cfg: '1.0.0',
      description: "Synthetic data check - Benford's Law - creditor",
      outcome: {
        subRuleRef: '.x01',
        text: 'At least 50 historical transactions required',
      },
    },
    {
      id: '001@1.0.0',
      cfg: '1.0.0',
      description: 'Derived account age - creditor',
      outcome: {
        subRuleRef: '.01',
        text: 'Creditor account is less than 1 day old',
      },
    },
    {
      id: '011@1.0.0',
      cfg: '1.0.0',
      description: 'Increased account activity: volume - creditor',
      outcome: {
        subRuleRef: '.01',
        text: 'The volume of recent incoming transactions is within acceptable limits for the creditor',
      },
    },
    {
      id: '028@1.0.0',
      cfg: '1.0.0',
      description: 'Age classification - debtor',
      outcome: {
        subRuleRef: '.04',
        text: 'The debtor is 50 years or older',
      },
    },
    {
      id: '084@1.0.0',
      cfg: '1.0.0',
      description: 'Multiple accounts associated with a creditor',
      outcome: {
        subRuleRef: '.01',
        text: 'Creditor has only one account',
      },
    },
    {
      id: 'EFRuP@1.0.0',
      cfg: 'none',
      description: 'Event-Flow Rule Processor',
      outcome: null,
    },
  ],
} as const;
