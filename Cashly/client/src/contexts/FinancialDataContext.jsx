import { createContext, useContext, useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { supabase } from '../lib/supabase';
import AuthContext from './AuthContext';

const FinancialDataContext = createContext(null);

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

const getDateBoundaries = (filter, sales, expenses) => {
    const now = new Date();
    let startDate;
    const endDate = now;

    if (filter === '30days' || filter === '30d') {
        startDate = new Date(now);
        startDate.setDate(now.getDate() - 30);
    } else if (filter === '90d') {
        startDate = new Date(now);
        startDate.setDate(now.getDate() - 90);
    } else if (filter === 'month') {
        startDate = new Date(now.getFullYear(), now.getMonth(), 1);
    } else {
        const allDates = [
            ...sales.map(s => toISO(s.date)),
            ...expenses.map(e => toISO(e.date))
        ].filter(Boolean).sort();
        startDate = allDates.length > 0 ? new Date(allDates[0]) : new Date(0);
    }

    return { startDate, endDate };
};

export const FinancialDataProvider = ({ children }) => {
    const { selectedBusiness } = useContext(AuthContext);

    const [rawSales, setRawSales] = useState([]);
    const [rawExpenses, setRawExpenses] = useState([]);
    const [rawReceivables, setRawReceivables] = useState([]);
    const [isLoading, setIsLoading] = useState(true);
    const [lastFetchTime, setLastFetchTime] = useState(0);
    const [dateRange, setDateRange] = useState('30days');

    const fetchLock = useRef(false);

    const fetchAllRows = async (table, businessId, orderCol) => {
        const pageSize = 1000;
        let from = 0;
        let all = [];
        while (true) {
            let q = supabase.from(table).select('*').eq('business_id', businessId).range(from, from + pageSize - 1);
            if (orderCol) q = q.order(orderCol, { ascending: false });
            const { data, error } = await q;
            if (error) throw error;
            const rows = data || [];
            all = all.concat(rows);
            if (rows.length < pageSize) break;
            from += pageSize;
        }
        return all;
    };

    const fetchFinancialData = useCallback(async () => {
        if (!selectedBusiness?.id) {
            setIsLoading(false);
            return;
        }
        if (fetchLock.current) return;
        fetchLock.current = true;
        setIsLoading(true);

        try {
            const [salesData, expData, recData] = await Promise.all([
                fetchAllRows('sales', selectedBusiness.id, 'date'),
                fetchAllRows('expenses', selectedBusiness.id, 'date'),
                fetchAllRows('receivables', selectedBusiness.id, null)
            ]);

            setRawSales(salesData);
            setRawExpenses(expData);
            setRawReceivables(recData);
            setLastFetchTime(Date.now());
        } catch (error) {
            console.error('FinancialDataContext: fetch error', error);
        } finally {
            setIsLoading(false);
            fetchLock.current = false;
        }
    }, [selectedBusiness?.id]);

    useEffect(() => {
        fetchFinancialData();
    }, [fetchFinancialData]);

    const refreshFinancialData = useCallback(() => {
        fetchLock.current = false;
        return fetchFinancialData();
    }, [fetchFinancialData]);

    const computedMetrics = useMemo(() => {
        const sales = rawSales;
        const expenses = rawExpenses;
        const receivables = rawReceivables;
        const hasRealData = sales.length > 0 || expenses.length > 0;

        const allTimeRevenue = sales.reduce((sum, s) => sum + (Number(s.amount) || 0), 0);
        const allTimeExpenses = expenses.reduce((sum, e) => sum + (Number(e.amount) || 0), 0);
        const cashBalance = allTimeRevenue - allTimeExpenses;

        const { startDate, endDate } = getDateBoundaries(dateRange, sales, expenses);
        const startISO = toISO(startDate);
        const endISO = toISO(endDate);

        const filteredSales = sales.filter(s => {
            const d = toISO(s.date);
            return d && d >= startISO && d <= endISO;
        });
        const filteredExpenses = expenses.filter(e => {
            const d = toISO(e.date);
            return d && d >= startISO && d <= endISO;
        });

        const totalRevenue = filteredSales.reduce((sum, s) => sum + (Number(s.amount) || 0), 0);
        const totalExpenses = filteredExpenses.reduce((sum, e) => sum + (Number(e.amount) || 0), 0);
        const netProfit = totalRevenue - totalExpenses;
        const profitMargin = totalRevenue > 0 ? Number(((netProfit / totalRevenue) * 100).toFixed(1)) : 0;

        const thirtyDaysAgo = new Date();
        thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);
        const thirtyDaysAgoISO = toISO(thirtyDaysAgo);
        const last30DaysExpenses = expenses
            .filter(e => {
                const d = toISO(e.date);
                return d && d >= thirtyDaysAgoISO;
            })
            .reduce((sum, e) => sum + (Number(e.amount) || 0), 0);
        const dailyBurn = last30DaysExpenses / 30;
        const runwayDays = dailyBurn > 0 ? Math.max(0, Math.floor(cashBalance / dailyBurn)) : 999;

        const msPerDay = 1000 * 60 * 60 * 24;
        const daysInPeriod = Math.max(1, Math.ceil((endDate - startDate) / msPerDay));

        let prevStartDate = new Date(startDate);
        if (dateRange === '30days' || dateRange === '30d') {
            prevStartDate.setDate(prevStartDate.getDate() - 30);
        } else if (dateRange === 'month') {
            const now = new Date();
            prevStartDate = new Date(now.getFullYear(), now.getMonth() - 1, 1);
        } else {
            prevStartDate = new Date(0);
        }
        const prevStartISO = toISO(prevStartDate);

        const prevSales = sales.filter(s => { const d = toISO(s.date); return d && d >= prevStartISO && d < startISO; });
        const prevExp = expenses.filter(e => { const d = toISO(e.date); return d && d >= prevStartISO && d < startISO; });
        const prevRev = prevSales.reduce((sum, s) => sum + (Number(s.amount) || 0), 0);
        const prevExpTotal = prevExp.reduce((sum, e) => sum + (Number(e.amount) || 0), 0);
        const salesTrend = prevRev > 0 ? Math.round(((totalRevenue - prevRev) / prevRev) * 100) : 0;
        const expensesTrend = prevExpTotal > 0 ? Math.round(((totalExpenses - prevExpTotal) / prevExpTotal) * 100) : 0;

        const salesCount = sales.length;
        const expensesCount = expenses.length;
        const totalRecords = salesCount + expensesCount;

        const now = new Date();
        const pendingReceivables = receivables.filter(r => r.status !== 'Paid');
        const overdueReceivables = pendingReceivables.filter(r => {
            const due = r.expected_payment_date || r.expectedPaymentDate;
            const iso = toISO(due);
            return iso && new Date(iso) < now;
        });

        const overdueTotal = overdueReceivables.reduce((sum, r) => sum + (Number(r.amount_due || r.amount) || 0), 0);
        const pendingTotal = pendingReceivables.reduce((sum, r) => sum + (Number(r.amount_due || r.amount) || 0), 0);
        const overdueCount = overdueReceivables.length;
        const topOverdueSorted = [...overdueReceivables].sort((a, b) => (Number(b.amount_due || b.amount) || 0) - (Number(a.amount_due || a.amount) || 0));
        const topOverdueClient = topOverdueSorted[0] ? {
            name: topOverdueSorted[0].customer_name || topOverdueSorted[0].customerName || 'Unknown',
            amount: Number(topOverdueSorted[0].amount_due || topOverdueSorted[0].amount) || 0,
            daysOverdue: Math.max(0, Math.floor((now - new Date(toISO(topOverdueSorted[0].expected_payment_date || topOverdueSorted[0].expectedPaymentDate))) / msPerDay))
        } : null;

        return {
            hasRealData,
            cashBalance,
            allTimeRevenue,
            allTimeExpenses,
            totalRevenue,
            totalExpenses,
            netProfit,
            profitMargin,
            dailyBurn,
            runwayDays,
            salesTrend,
            expensesTrend,
            salesCount,
            expensesCount,
            periodSalesCount: filteredSales.length,
            periodExpensesCount: filteredExpenses.length,
            totalRecords,
            totalReceivables: pendingTotal,
            pendingTotal,
            overdueTotal,
            overdueCount,
            topOverdueClient,
            daysInPeriod,
            startDate,
            endDate,
            filteredSales,
            filteredExpenses,
        };
    }, [rawSales, rawExpenses, rawReceivables, dateRange]);

    const aiGroundingPayload = useMemo(() => {
        const m = computedMetrics;
        const rangeName = dateRange === '30days' || dateRange === '30d' ? '30d'
            : dateRange === '90d' ? '90d'
            : dateRange === 'month' ? 'month'
            : 'all';

        return `SUMMARY_JSON:${JSON.stringify({
            range: rangeName,
            cashBalance: Math.round(m.cashBalance),
            periodRevenue: Math.round(m.totalRevenue),
            periodExpenses: Math.round(m.totalExpenses),
            netProfit: Math.round(m.netProfit),
            profitMargin: m.profitMargin,
            dailyBurn30: Math.round(m.dailyBurn),
            runwayDays: m.runwayDays,
            pendingTotal: Math.round(m.pendingTotal),
            overdueTotal: Math.round(m.overdueTotal),
            overdueCount: m.overdueCount,
            topOverdueClient: m.topOverdueClient,
            salesCount: m.salesCount,
            expensesCount: m.expensesCount
        })}`;
    }, [computedMetrics, dateRange]);

    const value = useMemo(() => ({
        rawSales,
        rawExpenses,
        rawReceivables,
        metrics: computedMetrics,
        dateRange,
        setDateRange,
        isLoading,
        lastFetchTime,
        refreshFinancialData,
        aiGroundingPayload,
    }), [rawSales, rawExpenses, rawReceivables, computedMetrics, dateRange, isLoading, lastFetchTime, refreshFinancialData, aiGroundingPayload]);

    return (
        <FinancialDataContext.Provider value={value}>
            {children}
        </FinancialDataContext.Provider>
    );
};

export const useFinancialData = () => {
    const ctx = useContext(FinancialDataContext);
    if (!ctx) throw new Error('useFinancialData must be used inside FinancialDataProvider');
    return ctx;
};

export default FinancialDataContext;
