import { PopcornTransaction } from '../types/popcorn';
import { normalizeSenderName } from '../services/popcornStorage';

function cleanNum(value: number): number {
  const n = Number(value) || 0;
  return parseFloat(n.toFixed(2));
}

export interface DealsDataSummaryInput {
  transactions: PopcornTransaction[];
  activeDealName?: string | null;
}

/**
 * Build a clean, compact, 100% pre-calculated JSON snapshot strictly from
 * the مامەڵە کردنی کاڵا (Commodity Deals, Trucks & Expenses) Firestore data.
 * Excludes retail warehouse inventory, sales invoices, and customer debts.
 */
export function buildDealsDataSummary({
  transactions = [],
  activeDealName = null,
}: DealsDataSummaryInput) {
  const overallSenderMap = new Map<
    string,
    { sender: string; totalTons: number; truckCount: number }
  >();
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
  let overallPlannedTons = 0;
  let overallArrivedTons = 0;
  let overallTrucksCount = 0;

  const deals = transactions.map((trans) => {
    const dealTrucks = Array.isArray(trans.trucks) ? trans.trucks : [];
    const dealExpenses = Array.isArray(trans.expenses) ? trans.expenses : [];
    const isCompleted = trans.status === 'completed';

    const totalTons = cleanNum(trans.config?.totalTons || 0);
    const buyPricePerTonUSD = cleanNum(trans.config?.buyPricePerTonUSD || 0);
    const sellPricePerTonUSD = cleanNum(trans.config?.sellingPricePerTonUSD || 0);

    // Group trucks by sender ("نێردراوە لەلایەن") for this deal
    const dealSenderMap = new Map<
      string,
      { sender: string; totalTons: number; truckCount: number }
    >();
    let sumTruckTons = 0;

    const trucksDetailed = dealTrucks.map((trk) => {
      const tons = cleanNum(trk.tonsCarried || 0);
      sumTruckTons += tons;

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

      return {
        plateNumber: trk.plateNumber || '',
        driverName: trk.driverName || '',
        tons,
        dispatchDate: trk.dispatchDate || '',
        destination: trk.destination || '',
        sentBy: senderLabel,
        notes: trk.notes || '',
      };
    });

    const arrivedTons = cleanNum(sumTruckTons > 0 ? sumTruckTons : isCompleted ? totalTons : 0);
    const remainingTons = cleanNum(Math.max(0, totalTons - arrivedTons));

    overallPlannedTons += totalTons;
    overallArrivedTons += arrivedTons;
    overallTrucksCount += dealTrucks.length;

    // Group expenses by branch & recipient ("نێردراوە بۆ کێ؟") for this deal
    let dealIranUSD = 0;
    let dealIraqUSD = 0;
    const dealRecipientMap = new Map<
      string,
      {
        recipient: string;
        totalUSD: number;
        totalIranToman: number;
        totalIraqIQD: number;
        expenseCount: number;
      }
    >();

    const expensesDetailed = dealExpenses.map((ex) => {
      const usd = cleanNum(ex.amountUSD || 0);
      const local = Number(ex.amountLocal) || 0;
      const exchangeRate = Number(ex.exchangeRate) || 0;
      const isIran = ex.region === 'iran';

      if (isIran) {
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
        if (isIran) dealRec.totalIranToman += local;
        else dealRec.totalIraqIQD += local;
        dealRec.expenseCount += 1;
      } else {
        dealRecipientMap.set(recipKey, {
          recipient: recipLabel,
          totalUSD: usd,
          totalIranToman: isIran ? local : 0,
          totalIraqIQD: !isIran ? local : 0,
          expenseCount: 1,
        });
      }

      const overallRec = overallRecipientMap.get(recipKey);
      if (overallRec) {
        overallRec.totalUSD += usd;
        if (isIran) overallRec.totalIranToman += local;
        else overallRec.totalIraqIQD += local;
        overallRec.expenseCount += 1;
      } else {
        overallRecipientMap.set(recipKey, {
          recipient: recipLabel,
          totalUSD: usd,
          totalIranToman: isIran ? local : 0,
          totalIraqIQD: !isIran ? local : 0,
          expenseCount: 1,
        });
      }

      const paidByLabel =
        ex.paidBy === 'partner'
          ? 'شەریک / هاوبەش'
          : ex.paidBy === 'me'
          ? 'لەلایەن منەوە'
          : 'هاوبەش';

      return {
        branch: isIran ? 'لقی ئێران (Iran)' : 'لقی عێراق (Iraq)',
        title: ex.title || (isIran ? 'خەرجی ئێران' : 'خەرجی عێراق'),
        amountUSD: usd,
        amountLocal: local > 0 ? Math.round(local) : 0,
        localCurrency: isIran ? 'تمەن' : 'دینار',
        exchangeRate: exchangeRate > 0 ? cleanNum(exchangeRate) : 0,
        date: ex.date || '',
        paidBy: paidByLabel,
        sentTo: recipLabel,
        notes: ex.notes || '',
      };
    });

    const tonsBySender = Array.from(dealSenderMap.values())
      .map((s) => ({ ...s, totalTons: cleanNum(s.totalTons) }))
      .sort((a, b) => b.totalTons - a.totalTons);

    const moneySentByRecipient = Array.from(dealRecipientMap.values())
      .map((r) => ({
        ...r,
        totalUSD: cleanNum(r.totalUSD),
        totalIranToman: Math.round(r.totalIranToman),
        totalIraqIQD: Math.round(r.totalIraqIQD),
      }))
      .sort((a, b) => b.totalUSD - a.totalUSD);

    return {
      name: trans.name,
      status: isCompleted ? 'تەواوکراو (completed)' : 'چالاک (active)',
      totalTons,
      arrivedTons,
      remainingTons,
      buyPricePerTonUSD,
      sellPricePerTonUSD: sellPricePerTonUSD > 0 ? sellPricePerTonUSD : null,
      hasPartner: Boolean(trans.config?.hasPartner),
      partnerName: trans.config?.hasPartner
        ? trans.config?.partnerName || 'هاوبەش'
        : 'بێ هاوبەش (تایبەت)',
      partnerSharePercent: trans.config?.hasPartner
        ? Number(trans.config?.partnerSharePercent) || 0
        : 0,
      truckCount: dealTrucks.length,
      tonsBySender,
      trucks: trucksDetailed,
      iranExpensesUSD: cleanNum(dealIranUSD),
      iraqExpensesUSD: cleanNum(dealIraqUSD),
      totalExpensesUSD: cleanNum(dealIranUSD + dealIraqUSD),
      moneySentByRecipient,
      expenses: expensesDetailed,
    };
  });

  const overallTonsBySender = Array.from(overallSenderMap.values())
    .map((s) => ({ ...s, totalTons: cleanNum(s.totalTons) }))
    .sort((a, b) => b.totalTons - a.totalTons);

  const overallMoneySentByRecipient = Array.from(overallRecipientMap.values())
    .map((r) => ({
      ...r,
      totalUSD: cleanNum(r.totalUSD),
      totalIranToman: Math.round(r.totalIranToman),
      totalIraqIQD: Math.round(r.totalIraqIQD),
    }))
    .sort((a, b) => b.totalUSD - a.totalUSD);

  return {
    generatedAt: new Date().toISOString(),
    section: 'مامەڵە کردنی کاڵا (Commodity Deals, Trucks & Expenses)',
    activeDealName: activeDealName || null,
    totalDeals: deals.length,
    activeDealsCount: transactions.filter((t) => t.status !== 'completed').length,
    completedDealsCount: transactions.filter((t) => t.status === 'completed').length,
    overallPlannedTons: cleanNum(overallPlannedTons),
    overallArrivedTons: cleanNum(overallArrivedTons),
    overallRemainingTons: cleanNum(Math.max(0, overallPlannedTons - overallArrivedTons)),
    overallTrucksCount,
    overallTonsBySender,
    overallExpenses: {
      iranExpensesUSD: cleanNum(overallIranExpensesUSD),
      iraqExpensesUSD: cleanNum(overallIraqExpensesUSD),
      totalExpensesUSD: cleanNum(overallIranExpensesUSD + overallIraqExpensesUSD),
    },
    overallMoneySentByRecipient,
    deals,
  };
}
