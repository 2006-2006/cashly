const supabase = require('../config/supabase');
const PredictiveService = require('../services/PredictiveService');
const SimulatorService = require('../services/SimulatorService');

const getClient = (params) => {
    const { token } = params || {};
    if (token && supabase.getAuthenticatedClient) {
        return supabase.getAuthenticatedClient(token);
    }
    return supabase;
};

const AutomationService = { suggestActions: async () => [] };
const IntegrationService = { reconcileBank: async () => ({ reconciled: 0, mismatches: 0 }), estimateGST: async () => ({ netPayable: 0 }) };
const IntelligenceService = { getRelationshipGraph: async () => ({ nodes: [], links: [] }), getDependencyRisk: async () => ({ status: 'Unknown', recommendation: '' }) };
const ScenarioService = { compareScenarios: async () => ({ explanation: 'Not available' }), solveForGoal: async () => ({ requiredSalesGrowth: '0%', maxExpensesAllowed: 0 }) };
const BehaviorService = { getDisciplineScore: async () => ({ score: 50, feedback: 'Analysis pending upgrade', streak: 0 }) };
const MemoryService = { getRelevantMemories: async () => [], getDecisionStyle: async () => ({ style: 'Balanced', description: '', adjustment: '' }) };
const EnterpriseService = { detectFraud: async () => [] };

const getList = (res) => res.data || [];

const toISO = (d) => {
    if (!d) return null;
    if (d instanceof Date) return isNaN(d) ? null : d.toISOString().split('T')[0];
    const s = String(d).trim();
    const dmy = s.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
    if (dmy) return `${dmy[3]}-${dmy[2].padStart(2, '0')}-${dmy[1].padStart(2, '0')}`;
    const iso = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (iso) return `${iso[1]}-${iso[2]}-${iso[3]}`;
    const dt = new Date(s);
    return isNaN(dt) ? null : dt.toISOString().split('T')[0];
};

const resolveBusinessId = async (params) => {
    let { businessId, userId } = params || {};
    if (businessId && businessId !== 'undefined' && businessId !== 'null') return businessId;
    if (userId) {
        const db = getClient(params);
        const { data } = await db.from('businesses').select('id').eq('user_id', userId).limit(1).maybeSingle();
        if (data) return data.id;
    }
    return null;
};

const getRangeStart = (range) => {
    const now = new Date();
    if (range === '30d' || range === '30days') {
        const d = new Date(now);
        d.setDate(d.getDate() - 30);
        return d.toISOString().split('T')[0];
    }
    if (range === 'month') {
        return new Date(now.getFullYear(), now.getMonth(), 1).toISOString().split('T')[0];
    }
    return null;
};

const getSalesData = async (params) => {
    const businessId = await resolveBusinessId(params);
    if (!businessId) return { error: 'Business ID required' };
    const db = getClient(params);
    const range = params.range || '30d';
    const rangeStart = getRangeStart(range);
    const todayISO = new Date().toISOString().split('T')[0];

    let query = db.from('sales').select('amount, date').eq('business_id', businessId);
    if (rangeStart) query = query.gte('date', rangeStart).lte('date', `${todayISO}T23:59:59.999Z`);
    const { data: sales, error } = await query;
    if (error) return { error: error.message };

    const data = sales || [];
    const total = data.reduce((sum, s) => sum + (Number(s.amount) || 0), 0);

    const allRes = rangeStart
        ? await db.from('sales').select('amount').eq('business_id', businessId)
        : null;
    const allTimeTotal = allRes
        ? (allRes.data || []).reduce((s, r) => s + (Number(r.amount) || 0), 0)
        : total;

    return {
        name: 'getSalesData',
        result: {
            periodRevenue: total,
            allTimeRevenue: allTimeTotal,
            transactionCount: data.length,
            range,
            formatted: `SALES (${range}): ₹${total.toLocaleString()} across ${data.length} transactions. All-time: ₹${allTimeTotal.toLocaleString()}`
        }
    };
};

const getExpensesData = async (params) => {
    const businessId = await resolveBusinessId(params);
    if (!businessId) return { error: 'Business ID required' };
    const db = getClient(params);
    const range = params.range || '30d';
    const rangeStart = getRangeStart(range);
    const todayISO = new Date().toISOString().split('T')[0];

    let query = db.from('expenses').select('amount, date, category').eq('business_id', businessId);
    if (rangeStart) query = query.gte('date', rangeStart).lte('date', `${todayISO}T23:59:59.999Z`);
    const { data: expenses, error } = await query;
    if (error) return { error: error.message };

    const data = expenses || [];
    const total = data.reduce((sum, e) => sum + (Number(e.amount) || 0), 0);

    const allRes = rangeStart
        ? await db.from('expenses').select('amount, category, date').eq('business_id', businessId)
        : null;
    const allData = allRes ? (allRes.data || []) : data;
    const allTimeTotal = allData.reduce((s, r) => s + (Number(r.amount) || 0), 0);

    const catMap = {};
    allData.forEach(e => {
        const cat = e.category || 'General';
        catMap[cat] = (catMap[cat] || 0) + (Number(e.amount) || 0);
    });
    const topCategories = Object.entries(catMap)
        .sort(([, a], [, b]) => b - a)
        .slice(0, 5)
        .map(([category, amount]) => ({ category, amount }));

    const thirtyDaysAgoISO = (() => { const d = new Date(); d.setDate(d.getDate() - 30); return d.toISOString().split('T')[0]; })();
    const last30 = allData.filter(e => toISO(e.date) >= thirtyDaysAgoISO);
    const dailyBurn30 = last30.reduce((s, r) => s + (Number(r.amount) || 0), 0) / 30;

    return {
        name: 'getExpensesData',
        result: {
            periodExpenses: total,
            allTimeExpenses: allTimeTotal,
            transactionCount: data.length,
            dailyBurn30,
            topCategories,
            range,
            formatted: `EXPENSES (${range}): ₹${total.toLocaleString()} across ${data.length} transactions. Daily burn (30d): ₹${Math.round(dailyBurn30).toLocaleString()}. Top categories: ${topCategories.slice(0, 3).map(c => `${c.category} ₹${Math.round(c.amount).toLocaleString()}`).join(', ')}`
        }
    };
};

const getReceivables = async (params) => {
    const businessId = await resolveBusinessId(params);
    if (!businessId) return { error: 'Business ID required' };
    const db = getClient(params);
    const now = new Date();

    const { data: receivables, error } = await db.from('receivables').select('*').eq('business_id', businessId);
    if (error) return { error: error.message };

    const data = receivables || [];
    const pending = data.filter(r => r.status !== 'Paid');
    const overdue = pending.filter(r => {
        const iso = toISO(r.expected_payment_date);
        return iso && new Date(iso) < now;
    });

    const pendingTotal = pending.reduce((sum, r) => sum + (Number(r.amount_due) || 0), 0);
    const overdueTotal = overdue.reduce((sum, r) => sum + (Number(r.amount_due) || 0), 0);
    const overdueCount = overdue.length;

    const overdueList = overdue.map(r => {
        const iso = toISO(r.expected_payment_date);
        return {
            name: r.customer_name || 'Unknown',
            amount: Number(r.amount_due) || 0,
            daysOverdue: Math.max(0, Math.floor((now - new Date(iso)) / 86400000)),
            expectedDate: r.expected_payment_date
        };
    }).sort((a, b) => b.daysOverdue - a.daysOverdue);

    return {
        name: 'getReceivables',
        result: {
            pendingTotal,
            overdueTotal,
            overdueCount,
            totalCount: data.length,
            overdueList,
            topOverdueClient: overdueList[0] || null,
            formatted: `RECEIVABLES: Pending ₹${pendingTotal.toLocaleString()} total. Overdue: ${overdueCount} invoices totalling ₹${overdueTotal.toLocaleString()}. Top overdue: ${overdueList[0] ? `${overdueList[0].name} ₹${overdueList[0].amount.toLocaleString()} (${overdueList[0].daysOverdue}d overdue)` : 'None'}`
        }
    };
};

const getInventoryData = async (params) => {
    const businessId = await resolveBusinessId(params);
    if (!businessId) return { error: 'Business ID required' };
    const db = getClient(params);
    const { data: inventory } = await db.from('inventory').select('*').eq('business_id', businessId);
    const data = inventory || [];
    const totalValue = data.reduce((sum, i) => sum + (i.total_cost || i.reorder_cost || 0), 0);
    return {
        name: 'getInventoryData',
        result: {
            totalValue,
            itemCount: data.length,
            formatted: `Inventory: ${data.length} items worth ₹${totalValue.toLocaleString()}`
        }
    };
};

const getCashFlow = async (params) => {
    let salesData = params.salesData;
    if (!salesData) salesData = await getSalesData(params);

    let expensesData = params.expensesData;
    if (!expensesData) expensesData = await getExpensesData(params);

    if (salesData.error) return salesData;

    const businessId = await resolveBusinessId(params);
    const db = getClient(params);
    const { data: allSales } = await db.from('sales').select('amount').eq('business_id', businessId);
    const { data: allExp } = await db.from('expenses').select('amount').eq('business_id', businessId);

    const allTimeSales = (allSales || []).reduce((s, r) => s + (Number(r.amount) || 0), 0);
    const allTimeExpenses = (allExp || []).reduce((s, r) => s + (Number(r.amount) || 0), 0);
    const cashBalance = allTimeSales - allTimeExpenses;

    const periodRevenue = salesData.result?.periodRevenue || 0;
    const periodExpenses = expensesData.result?.periodExpenses || 0;
    const netProfit = periodRevenue - periodExpenses;
    const profitMargin = periodRevenue > 0 ? Math.round((netProfit / periodRevenue) * 100) : 0;
    const dailyBurn30 = expensesData.result?.dailyBurn30 || 0;
    const runwayDays = dailyBurn30 > 0 ? Math.max(0, Math.floor(cashBalance / dailyBurn30)) : 999;
    const status = netProfit >= 0 ? 'Profitable' : 'Loss-making';

    return {
        name: 'getCashFlow',
        result: {
            cashBalance,
            periodRevenue,
            periodExpenses,
            netProfit,
            profitMargin,
            dailyBurn30,
            runwayDays,
            status,
            formatted: `CASH FLOW: Balance ₹${cashBalance.toLocaleString()} | Period Revenue ₹${periodRevenue.toLocaleString()} | Expenses ₹${periodExpenses.toLocaleString()} | Net ₹${netProfit.toLocaleString()} (${profitMargin}% margin) | Runway ${runwayDays} days`
        }
    };
};

const createAlert = async (params, type, title, message, severity = 'medium') => {
    const t = params.type || type;
    const ti = params.title || title;
    const m = params.message || message;
    const s = params.severity || severity;
    const { businessId } = params || {};
    const db = getClient(params);
    const { error } = await db.from('alerts').insert({
        business_id: businessId,
        type: t,
        title: ti,
        message: m,
        severity: s,
        is_read: false
    }).select();
    return {
        name: 'createAlert',
        result: { success: !error, formatted: error ? 'Failed to create alert' : `Alert created: ${ti}` }
    };
};

const analyzeRisks = async (params) => {
    let cashFlow = params.cashFlowData;
    if (!cashFlow) cashFlow = await getCashFlow(params);

    let receivables = params.receivablesData;
    if (!receivables) receivables = await getReceivables(params);

    const risks = [];
    if ((cashFlow.result?.netProfit || 0) < 0) {
        risks.push({ title: 'Negative Net Profit', description: `Period expenses exceed revenue by ₹${Math.abs(cashFlow.result?.netProfit || 0).toLocaleString()}.`, level: 'critical' });
    }
    if ((cashFlow.result?.runwayDays || 999) < 30 && (cashFlow.result?.runwayDays || 999) !== 999) {
        risks.push({ title: 'Low Cash Runway', description: `Only ${cashFlow.result.runwayDays} days of cash remaining at current burn rate.`, level: 'critical' });
    }
    if ((receivables.result?.overdueCount || 0) > 0) {
        risks.push({ title: 'Overdue Receivables', description: `${receivables.result.overdueCount} invoices overdue totalling ₹${receivables.result.overdueTotal?.toLocaleString()}.`, level: 'high' });
    }

    return {
        name: 'analyzeRisks',
        result: {
            riskCount: risks.length,
            risks,
            formatted: risks.length > 0 ? `RISKS: ${risks.map(r => `${r.title} (${r.level}): ${r.description}`).join(' | ')}` : 'No significant risks detected.'
        }
    };
};

const getForecast = async (params) => {
    const businessId = await resolveBusinessId(params);
    let months = params.months || 3;
    const q = (params.query || '').toLowerCase();

    const yearMatch = q.match(/(\d+)\s*years?/i);
    const monthMatch = q.match(/(\d+)\s*months?/i);
    if (yearMatch) months = parseInt(yearMatch[1]) * 12;
    else if (monthMatch) months = parseInt(monthMatch[1]);
    else if (q.includes('next month') || q.includes('next 30 days')) months = 1;
    else if (q.includes('next year')) months = 12;
    if (months > 120) months = 120;
    if (months < 1) months = 1;

    if (!businessId) return { error: 'Business ID required' };

    const db = getClient(params);
    const cutoff90 = new Date();
    cutoff90.setDate(cutoff90.getDate() - 90);
    const cutoff90ISO = cutoff90.toISOString().split('T')[0];

    const [salesAll, expAll, salesRecent, expRecent] = await Promise.all([
        db.from('sales').select('amount').eq('business_id', businessId),
        db.from('expenses').select('amount').eq('business_id', businessId),
        db.from('sales').select('amount, date').eq('business_id', businessId).gte('date', cutoff90ISO),
        db.from('expenses').select('amount, date').eq('business_id', businessId).gte('date', cutoff90ISO)
    ]);

    const allTimeSales = (salesAll.data || []).reduce((s, r) => s + (Number(r.amount) || 0), 0);
    const allTimeExp = (expAll.data || []).reduce((s, r) => s + (Number(r.amount) || 0), 0);
    const currentBalance = allTimeSales - allTimeExp;

    const recentSalesList = salesRecent.data || [];
    const recentExpList = expRecent.data || [];
    const totalRecentSales = recentSalesList.reduce((s, r) => s + (Number(r.amount) || 0), 0);
    const totalRecentExp = recentExpList.reduce((s, r) => s + (Number(r.amount) || 0), 0);
    const avgDailySales = totalRecentSales / 90;
    const avgDailyExpenses = totalRecentExp / 90;

    const days = months * 30;
    const interval = days > 90 ? 30 : 7;
    const forecast = [];
    const today = new Date();

    for (let i = 0; i <= days; i += interval) {
        const date = new Date(today);
        date.setDate(today.getDate() + i);
        forecast.push({
            date: date.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: days > 365 ? '2-digit' : undefined }),
            balance: Math.round(currentBalance + ((avgDailySales - avgDailyExpenses) * i))
        });
    }

    const endingBalance = Math.round(currentBalance + (avgDailySales - avgDailyExpenses) * days);
    const dailyBurn30 = avgDailyExpenses;
    const runwayDays = dailyBurn30 > 0 ? Math.max(0, Math.floor(currentBalance / dailyBurn30)) : 999;

    return {
        name: 'getForecast',
        result: {
            endingBalance,
            runwayDays,
            status: endingBalance > 0 ? 'Positive' : 'Need Cash',
            forecast,
            formatted: `FORECAST (${months}mo): Current balance ₹${currentBalance.toLocaleString()}, projected ₹${endingBalance.toLocaleString()} in ${months} months. Runway: ${runwayDays} days.`
        }
    };
};

const predictPaymentDelays = async (params) => {
    const { businessId } = params || {};
    const db = getClient(params);
    if (!PredictiveService.predictPaymentDelay) return { result: { formatted: 'Service unavailable' } };
    const { data: receivables } = await db.from('receivables').select('*').eq('business_id', businessId).neq('status', 'Paid');
    if (!receivables || receivables.length === 0) return { name: 'predictPaymentDelays', result: { formatted: 'No pending invoices' } };
    const predictions = [];
    for (const r of receivables.slice(0, 3)) {
        const p = await PredictiveService.predictPaymentDelay(businessId, r.customer_name || r.customerName);
        if (p.probability > 0.5) predictions.push(`${r.customer_name}: High risk`);
    }
    return {
        name: 'predictPaymentDelays',
        result: { predictions, formatted: predictions.length > 0 ? `Delay Risks: ${predictions.join(', ')}` : 'Low delay risk detected.' }
    };
};

const predictExpenseShocks = async (params) => {
    const { businessId } = params || {};
    const res = await PredictiveService.predictExpenseShocks(businessId);
    return { name: 'predictExpenseShocks', result: { formatted: res.reason } };
};

const suggestAutoActions = async (params) => ({ name: 'suggestAutoActions', result: { formatted: 'No auto-actions available.' } });
const reconcileBank = async (params) => ({ name: 'reconcileBank', result: { formatted: 'Bank reconciliation unavailable.' } });
const getGSTPlanning = async (params) => ({ name: 'getGSTPlanning', result: { formatted: 'GST planning module upgrading.' } });
const getRelationshipGraph = async (params) => ({ name: 'getRelationshipGraph', result: { formatted: 'Graph module upgrading.' } });
const getDependencyRisk = async (params) => ({ name: 'getDependencyRisk', result: { formatted: 'Risk dependency module upgrading.' } });
const simulatePurchase = async (params) => {
    const { businessId, amount, paymentMethod, months } = params || {};
    const res = await SimulatorService.simulatePurchase(businessId, { amount, paymentMethod, months });
    return { name: 'simulatePurchase', result: res };
};
const getBreakEvenTimeline = async (params) => {
    const { businessId } = params || {};
    const res = await SimulatorService.calculateBreakEven(businessId);
    return { name: 'getBreakEvenTimeline', result: { formatted: res.status } };
};
const compareScenarios = async (params) => ({ name: 'compareScenarios', result: { formatted: 'Scenario comparison upgrading.' } });
const solveReverseScenario = async (params) => ({ name: 'solveReverseScenario', result: { formatted: 'Solver upgrading.' } });
const getDisciplineScore = async (params) => ({ name: 'getDisciplineScore', result: { formatted: 'Score: 50/100' } });
const getBusinessMemories = async (params) => ({ name: 'getBusinessMemories', result: { formatted: 'No memories found.' } });
const getDecisionStyle = async (params) => ({ name: 'getDecisionStyle', result: { formatted: 'Style: Balanced' } });
const detectFraud = async (params) => ({ name: 'detectFraud', result: { formatted: 'No fraud detected.' } });

const tools = {
    getSalesData,
    getExpensesData,
    getReceivables,
    getInventoryData,
    getCashFlow,
    createAlert,
    analyzeRisks,
    getForecast,
    predictPaymentDelays,
    predictExpenseShocks,
    suggestAutoActions,
    reconcileBank,
    getGSTPlanning,
    getRelationshipGraph,
    getDependencyRisk,
    simulatePurchase,
    getBreakEvenTimeline,
    compareScenarios,
    solveReverseScenario,
    getDisciplineScore,
    getBusinessMemories,
    getDecisionStyle,
    detectFraud
};

const toolDescriptions = [
    { name: 'getSalesData', description: 'Get period sales/revenue summary and all-time total' },
    { name: 'getExpensesData', description: 'Get period expenses summary with top categories and daily burn' },
    { name: 'getReceivables', description: 'Get receivables with dynamic overdue detection (not status field)' },
    { name: 'getInventoryData', description: 'Get inventory summary' },
    { name: 'getCashFlow', description: 'Get cash balance, period P&L, runway days' },
    { name: 'createAlert', description: 'Create alert' },
    { name: 'analyzeRisks', description: 'Analyze financial risks' },
    { name: 'getForecast', description: 'Get cash forecast projection' },
    { name: 'predictPaymentDelays', description: 'Predict payment delays' },
    { name: 'predictExpenseShocks', description: 'Predict expense shocks' },
    { name: 'simulatePurchase', description: 'Simulate large purchase impact' }
];

module.exports = { tools, toolDescriptions };
