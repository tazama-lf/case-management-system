// SPDX-License-Identifier: Apache-2.0

/**
 * Sanitized alert_data from the CMS #408 HTML prototype:
 * https://github.com/tazama-lf/case-management-system/issues/408
 * Source SHA-256: b62ffc041ed42825f7ef1c037de3025597c53365e909bc8132612e03e928dcdc
 *
 * One canonical copy preserves 33 numeric rules and EFRuP, their original order,
 * exact values and runtime reasons. The evaluation UUID is synthetic; operational
 * metadata and transaction, party, account and user data are omitted.
 * The prototype supplies no stored network map or proof of historical accuracy.
 */
export const cms408PrototypeEvaluation = {
  evaluationID: '00000000-0000-4000-8000-000000000408',
  status: 'ALRT',
  tadpResult: {
    id: '004@1.0.0',
    cfg: '1.0.0',
    typologyResult: [
      {
        id: 'typology-processor@1.0.0',
        cfg: '000@1.0.0',
        result: 2500,
        review: true,
        tenantId: 'DEFAULT',
        workflow: {
          flowProcessor: 'EFRuP@1.0.0',
          alertThreshold: 2200,
          interdictionThreshold: 2600,
        },
        ruleResults: [
          { id: '007@1.0.0', cfg: '1.0.0', wght: 0, tenantId: 'DEFAULT', subRuleRef: '.03', indpdntVarbl: 19 },
          { id: '044@1.0.0', cfg: '1.0.0', wght: 0, tenantId: 'DEFAULT', subRuleRef: '.04', indpdntVarbl: 11 },
          { id: '030@1.0.0', cfg: '1.0.0', wght: 0, tenantId: 'DEFAULT', subRuleRef: '.03', indpdntVarbl: 11 },
          {
            id: '074@1.0.0',
            cfg: '1.0.0',
            wght: 0,
            reason: 'invalid input syntax for type double precision: ""',
            tenantId: 'DEFAULT',
            subRuleRef: '.err',
            indpdntVarbl: 0,
          },
          { id: '048@1.0.0', cfg: '1.0.0', wght: 400, tenantId: 'DEFAULT', subRuleRef: '.03', indpdntVarbl: 900 },
          { id: '018@1.0.0', cfg: '1.0.0', wght: 200, tenantId: 'DEFAULT', subRuleRef: '.02', indpdntVarbl: 9.090909090909092 },
          { id: '091@1.0.0', cfg: '1.0.0', wght: 0, tenantId: 'DEFAULT', subRuleRef: '.01', indpdntVarbl: 900 },
          { id: '027@1.0.0', cfg: '1.0.0', wght: 0, tenantId: 'DEFAULT', subRuleRef: '.x01', indpdntVarbl: 0 },
          { id: '003@1.0.0', cfg: '1.0.0', wght: 0, tenantId: 'DEFAULT', subRuleRef: '.01', indpdntVarbl: 8894 },
          { id: '016@1.0.0', cfg: '1.0.0', wght: 200, tenantId: 'DEFAULT', subRuleRef: '.02', indpdntVarbl: 11 },
          { id: '083@1.0.0', cfg: '1.0.0', wght: 0, tenantId: 'DEFAULT', subRuleRef: '.01', indpdntVarbl: 1 },
          { id: '010@1.0.0', cfg: '1.0.0', wght: 0, tenantId: 'DEFAULT', subRuleRef: '.01', indpdntVarbl: 11 },
          { id: '020@1.0.0', cfg: '1.0.0', wght: 400, tenantId: 'DEFAULT', subRuleRef: '.03', indpdntVarbl: 900 },
          { id: '054@1.0.0', cfg: '1.0.0', wght: 0, tenantId: 'DEFAULT', subRuleRef: '.x01', indpdntVarbl: 0 },
          {
            id: '075@1.0.0',
            cfg: '1.0.0',
            wght: 0,
            reason: 'invalid input syntax for type double precision: ""',
            tenantId: 'DEFAULT',
            subRuleRef: '.err',
            indpdntVarbl: 0,
          },
          { id: '017@1.0.0', cfg: '1.0.0', wght: 200, tenantId: 'DEFAULT', subRuleRef: '.02', indpdntVarbl: 11 },
          { id: '024@1.0.0', cfg: '1.0.0', wght: 0, tenantId: 'DEFAULT', subRuleRef: '.x01', indpdntVarbl: 0 },
          { id: '026@1.0.0', cfg: '1.0.0', wght: 0, tenantId: 'DEFAULT', subRuleRef: '.x01', indpdntVarbl: 0 },
          { id: '021@1.0.0', cfg: '1.0.0', wght: 0, tenantId: 'DEFAULT', subRuleRef: '.01', indpdntVarbl: 1 },
          { id: '045@1.0.0', cfg: '1.0.0', wght: 0, tenantId: 'DEFAULT', subRuleRef: '.04', indpdntVarbl: 11 },
          { id: '006@1.0.0', cfg: '1.0.0', wght: 0, tenantId: 'DEFAULT', subRuleRef: '.01', indpdntVarbl: 1 },
          { id: '076@1.0.0', cfg: '1.0.0', wght: 200, tenantId: 'DEFAULT', subRuleRef: '.01', indpdntVarbl: 5075 },
          { id: '002@1.0.0', cfg: '1.0.0', wght: 0, tenantId: 'DEFAULT', subRuleRef: '.01', indpdntVarbl: 0 },
          { id: '090@1.0.0', cfg: '1.0.0', wght: 0, tenantId: 'DEFAULT', subRuleRef: '.01', indpdntVarbl: 0 },
          { id: '004@1.0.0', cfg: '1.0.0', wght: 0, tenantId: 'DEFAULT', subRuleRef: '.01', indpdntVarbl: 8894 },
          { id: '025@1.0.0', cfg: '1.0.0', wght: 0, tenantId: 'DEFAULT', subRuleRef: '.x01', indpdntVarbl: 0 },
          { id: '078@1.0.0', cfg: '1.0.0', wght: 100, tenantId: 'DEFAULT', subRuleRef: '.02', indpdntVarbl: 0 },
          { id: '008@1.0.0', cfg: '1.0.0', wght: 400, tenantId: 'DEFAULT', subRuleRef: '.03', indpdntVarbl: 3 },
          { id: '063@1.0.0', cfg: '1.0.0', wght: 0, tenantId: 'DEFAULT', subRuleRef: '.x01', indpdntVarbl: 0 },
          { id: '001@1.0.0', cfg: '1.0.0', wght: 0, tenantId: 'DEFAULT', subRuleRef: '.01', indpdntVarbl: 54173 },
          { id: '011@1.0.0', cfg: '1.0.0', wght: 0, tenantId: 'DEFAULT', subRuleRef: '.01', indpdntVarbl: 11 },
          { id: '028@1.0.0', cfg: '1.0.0', wght: 400, tenantId: 'DEFAULT', subRuleRef: '.04', indpdntVarbl: 56 },
          { id: '084@1.0.0', cfg: '1.0.0', wght: 0, tenantId: 'DEFAULT', subRuleRef: '.01', indpdntVarbl: 1 },
          { id: 'EFRuP@1.0.0', cfg: 'none', wght: 0, tenantId: 'DEFAULT', subRuleRef: 'none', indpdntVarbl: 0 },
        ],
      },
    ],
  },
} as const;
