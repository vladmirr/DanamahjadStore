import { Product, CustomerDebtSummary, DashboardMetrics } from '../types';
import { PopcornTransaction } from '../types/popcorn';
import { normalizeSenderName } from '../services/popcornStorage';

function cleanNum(value: number): number {
  const n = Number(value) || 0;
  return parseFloat(n.toFixed(2));
}

export interface FinancialDataSummaryInput {
  products: Product[];
  customers: CustomerDebtSummary[];
  metrics: DashboardMetrics;
  transactions: PopcornTransaction[];
}

/**
 * Build a clean, compact, 100% pre-calculated JSON snapshot from live Firestore data
 * so Gemini always answers with exact numbers without hallucination.
 */
export function buildFinancialDataSummary({
  products = [],
  customers = [],
  metrics,
  transactions = [],
}: FinancialDataSummaryInput) {
  // ------------------------------------------------------------------
  // 1. INVENTORY SUMMARY
  // ------------------------------------------------------------------
  let totalCapitalIQD = 0;
  let totalCapitalUSD = 0;

  const productList = products.map((p) => {
    const currency = p.currency === 'USD' ? 'USD' : 'IQD';
    const availableUnits = cleanNum(p.totalUnits);
    const unitsPerCarton = Number(p.unitsPerCarton) || 1;
    const availableCartons = cleanNum(
      typeof p.cartons === 'number' ? p.cartons : availableUnits / unitsPerCarton
    );
    const avgBuyPrice = cleanNum(p.costPricePerUnit);
    const sellPrice = cleanNum(p.sellingPricePerUnit);
    const itemCapital = cleanNum(availableUnits * avgBuyPrice);

    if (currency === 'USD') {
      totalCapitalUSD += itemCapital;
    } else {
      totalCapitalIQD += itemCapital;
    }

    return {
      name: p.name,
      availableCartons,
      availableUnits,
      avgBuyPrice,
      sellPrice,
      totalCapital: itemCapital,
      minStockThreshold: Number(p.minStockThreshold) || 0,
      currency,
    };
  });

  const lowOrOutOfStockItems = productList
    .filter((p) => p.availableUnits <= 0 || p.availableUnits <= p.minStockThreshold)
    .map((p) => ({
      name: p.name,
      availableCartons: p.availableCartons,
      availableUnits: p.availableUnits,
      minStockThreshold: p.minStockThreshold,
      status: p.availableUnits <= 0 ? 'out_of_stock' : 'low_stock',
      currency: p.currency,
    }));

  // ------------------------------------------------------------------
  // 2. CUSTOMER DEBTS & SALES
  // ------------------------------------------------------------------
  const indebtedCustomers = customers
    .filter((c) => (Number(c.outstandingDebt) || 0) > 0 || (Number(c.outstandingDebtUSD) || 0) > 0)
    .map((c) => ({
      name: c.name,
      remainingIQD: cleanNum(c.outstandingDebt),
      remainingUSD: cleanNum(c.outstandingDebtUSD || 0),
      totalPurchasesIQD: cleanNum(c.totalPurchases),
      totalPurchasesUSD: cleanNum(c.totalPurchasesUSD || 0),
      totalPaidIQD: cleanNum(c.totalPaid),
      totalPaidUSD: cleanNum(c.totalPaidUSD || 0),
    }))
    .sort((a, b) => b.remainingIQD + b.remainingUSD * 1500 - (a.remainingIQD + a.remainingUSD * 1500));

  const totalRemainingDebtIQD = cleanNum(
    metrics?.totalOutstandingDebt ??
      customers.reduce((acc, c) => acc + (Number(c.outstandingDebt) || 0), 0)
  );
  const totalRemainingDebtUSD = cleanNum(
    metrics?.totalOutstandingDebtUSD ??
      customers.reduce((acc, c) => acc + (Number(c.outstandingDebtUSD) || 0), 0)
  );

  // ------------------------------------------------------------------
  // 3. DEALS, TRUCKS, SENDERS & EXPENSES/RECIPIENTS
  // ------------------------------------------------------------------
  const overallSenderMap = new Map<string, { sender: string; totalTons: number; truckCount: number }>();
  const overallRecipientMap = new Map<
    string,
    {
      recipient: string;
      totalUSD: number;
      totalIranToman: number;
      totalIraqIQD: number;
      expenseCount: number;
    }
  >();

  let overallIranExpensesUSD = 0;
  let overallIraqExpensesUSD = 0;

  const dealsList = transactions.map((trans) => {
    const dealTrucks = Array.isArray(trans.trucks) ? trans.trucks : [];
    const dealExpenses = Array.isArray(trans.expenses) ? trans.expenses : [];

    // Group trucks by sender for this deal
    const dealSenderMap = new Map<string, { sender: string; totalTons: number; truckCount: number }>();
    let totalTruckTons = 0;

    for (const trk of dealTrucks) {
      const tons = Number(trk.tonsCarried) || 0;
      totalTruckTons += tons;

      const cleanedSender = normalizeSenderName(trk.sentBy || '');
      const senderLabel = cleanedSender || 'دیاری نەکراوە';
      const senderKey = cleanedSender ? cleanedSender.toLowerCase() : '__unspecified__';

      const dealEntry = dealSenderMap.get(senderKey);
      if (dealEntry) {
        dealEntry.totalTons += tons;
        dealEntry.truckCount += 1;
      } else {
        dealSenderMap.set(senderKey, { sender: senderLabel, totalTons: tons, truckCount: 1 });
      }

      const overallEntry = overallSenderMap.get(senderKey);
      if (overallEntry) {
        overallEntry.totalTons += tons;
        overallEntry.truckCount += 1;
      } else {
        overallSenderMap.set(senderKey, { sender: senderLabel, totalTons: tons, truckCount: 1 });
      }
    }

    // Group expenses by branch & recipient for this deal
    let dealIranUSD = 0;
    let dealIraqUSD = 0;
    const dealRecipientMap = new Map<
      string,
      { recipient: string; totalUSD: number; expenseCount: number }
    >();

    for (const ex of dealExpenses) {
      const usd = Number(ex.amountUSD) || 0;
      const local = Number(ex.amountLocal) || 0;

      if (ex.region === 'iran') {
        dealIranUSD += usd;
        overallIranExpensesUSD += usd;
      } else {
        dealIraqUSD += usd;
        overallIraqExpensesUSD += usd;
      }

      const cleanedRecip = normalizeSenderName(ex.sentTo || '');
      const recipLabel = cleanedRecip || 'دیاری نەکراوە';
      const recipKey = cleanedRecip ? cleanedRecip.toLowerCase() : '__unspecified__';

      const dealRec = dealRecipientMap.get(recipKey);
      if (dealRec) {
        dealRec.totalUSD += usd;
        dealRec.expenseCount += 1;
      } else {
        dealRecipientMap.set(recipKey, { recipient: recipLabel, totalUSD: usd, expenseCount: 1 });
      }

      const overallRec = overallRecipientMap.get(recipKey);
      if (overallRec) {
        overallRec.totalUSD += usd;
        if (ex.region === 'iran') overallRec.totalIranToman += local;
        if (ex.region === 'iraq') overallRec.totalIraqIQD += local;
        overallRec.expenseCount += 1;
      } else {
        overallRecipientMap.set(recipKey, {
          recipient: recipLabel,
          totalUSD: usd,
          totalIranToman: ex.region === 'iran' ? local : 0,
          totalIraqIQD: ex.region === 'iraq' ? local : 0,
          expenseCount: 1,
        });
      }
    }

    return {
      name: trans.name,
      status: trans.status || 'active',
      plannedTons: cleanNum(trans.config?.totalTons || 0),
      arrivedTons: cleanNum(totalTruckTons),
      buyPricePerTonUSD: cleanNum(trans.config?.buyPricePerTonUSD || 0),
      sellPricePerTonUSD: cleanNum(trans.config?.sellingPricePerTonUSD || 0),
      hasPartner: Boolean(trans.config?.hasPartner),
      partnerName: trans.config?.partnerName || '',
      partnerSharePercent: Number(trans.config?.partnerSharePercent) || 0,
      truckCount: dealTrucks.length,
      tonsBySender: Array.from(dealSenderMap.values()).map((s) => ({
        ...s,
        totalTons: cleanNum(s.totalTons),
      })),
      iranExpensesUSD: cleanNum(dealIranUSD),
      iraqExpensesUSD: cleanNum(dealIraqUSD),
      totalExpensesUSD: cleanNum(dealIranUSD + dealIraqUSD),
      moneySentByRecipient: Array.from(dealRecipientMap.values()).map((r) => ({
        ...r,
        totalUSD: cleanNum(r.totalUSD),
      })),
    };
  });

  const overallTonsBySender = Array.from(overallSenderMap.values())
    .map((s) => ({ ...s, totalTons: cleanNum(s.totalTons) }))
    .sort((a, b) => b.totalTons - a.totalTons);

  const moneySentByRecipient = Array.from(overallRecipientMap.values())
    .map((r) => ({
      ...r,
      totalUSD: cleanNum(r.totalUSD),
      totalIranToman: Math.round(r.totalIranToman),
      totalIraqIQD: Math.round(r.totalIraqIQD),
    }))
    .sort((a, b) => b.totalUSD - a.totalUSD);

  return {
    generatedAt: new Date().toISOString(),
    inventory: {
      totalItems: productList.length,
      lowOrOutOfStockCount: lowOrOutOfStockItems.length,
      lowOrOutOfStockItems,
      totalCapitalIQD: cleanNum(totalCapitalIQD),
      totalCapitalUSD: cleanNum(totalCapitalUSD),
      products: productList,
    },
    customersAndDebts: {
      totalCustomers: customers.length,
      indebtedCustomersCount: indebtedCustomers.length,
      totalRemainingDebtIQD,
      totalRemainingDebtUSD,
      totalGrossSalesIQD: cleanNum(metrics?.totalGrossSales || 0),
      totalGrossSalesUSD: cleanNum(metrics?.totalGrossSalesUSD || 0),
      totalCashReceivedIQD: cleanNum(metrics?.totalCashReceived || 0),
      totalCashReceivedUSD: cleanNum(metrics?.totalCashReceivedUSD || 0),
      indebtedCustomers,
    },
    dealsAndTrucks: {
      totalDeals: dealsList.length,
      activeDealsCount: dealsList.filter((d) => d.status !== 'completed').length,
      completedDealsCount: dealsList.filter((d) => d.status === 'completed').length,
      overallTonsBySender,
      deals: dealsList,
    },
    expensesAndRecipients: {
      totalIranExpensesUSD: cleanNum(overallIranExpensesUSD),
      totalIraqExpensesUSD: cleanNum(overallIraqExpensesUSD),
      totalExpensesUSD: cleanNum(overallIranExpensesUSD + overallIraqExpensesUSD),
      moneySentByRecipient,
    },
  };
}
