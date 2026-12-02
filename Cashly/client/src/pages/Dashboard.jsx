import React, { useState, useEffect, useContext, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { AreaChart, Area, LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer } from 'recharts';
import {
    Bell, Wallet, Calendar, Target, Database,
    ArrowUpCircle, ArrowDownCircle,
    Flame, Shield, AlertTriangle, ArrowRight, BrainCircuit, Download, ArrowUpRight, Upload, Sparkles
} from 'lucide-react';
import { motion as Motion, AnimatePresence } from 'framer-motion';
import ReactMarkdown from 'react-markdown';
import api from '../api/axios';
import { supabase } from '../lib/supabase';
import { calculateForecast } from '../lib/forecast';
import AuthContext from '../contexts/AuthContext';
import { useFinancialData } from '../contexts/FinancialDataContext';
import { useDisplay } from '../contexts/DisplayContext';
import { formatCurrency, formatDate } from '../lib/formatters';
import Sidebar from '../components/Sidebar';
import { NotificationPanel } from '../components/ui/notification-panel';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { robotoBase64 } from '../lib/pdfFont';

// ─── Beautiful Markdown Renderer for AI Chat ───────────────────────────────────────
// Renders markdown from the AI with custom styled components so symbols like
// ## and **bold** never appear raw — they become real headings and bold text.
const MarkdownMessage = ({ content }) => (
    <ReactMarkdown
        components={{
            // h1, h2, h3 — styled as section headings
            h1: ({ children }) => (
                <p className="text-sm font-bold text-white mb-1.5 mt-2 first:mt-0 flex items-center gap-1.5 leading-snug">
                    {children}
                </p>
            ),
            h2: ({ children }) => (
                <p className="text-sm font-bold text-white mb-1.5 mt-2 first:mt-0 flex items-center gap-1.5 leading-snug">
                    {children}
                </p>
            ),
            h3: ({ children }) => (
                <p className="text-xs font-semibold text-indigo-300 mb-1 mt-1.5 first:mt-0 leading-snug">
                    {children}
                </p>
            ),
            // Paragraphs — comfortable line height, subtle color
            p: ({ children }) => (
                <p className="text-sm text-neutral-200 leading-relaxed mb-1.5 last:mb-0">
                    {children}
                </p>
            ),
            // Bold — bright white, slightly larger
            strong: ({ children }) => (
                <strong className="font-semibold text-white">{children}</strong>
            ),
            // Italic
            em: ({ children }) => (
                <em className="italic text-neutral-300">{children}</em>
            ),
            // Unordered list — custom bullet with spacing
            ul: ({ children }) => (
                <ul className="space-y-1 my-1.5 pl-1">{children}</ul>
            ),
            // Ordered list
            ol: ({ children }) => (
                <ol className="space-y-1 my-1.5 pl-1 list-decimal list-inside">{children}</ol>
            ),
            // List items — flex row with a colored dot
            li: ({ children }) => (
                <li className="flex items-start gap-2 text-sm text-neutral-200 leading-relaxed">
                    <span className="mt-1.5 w-1.5 h-1.5 rounded-full bg-indigo-400 flex-shrink-0" />
                    <span>{children}</span>
                </li>
            ),
            // Blockquote — left border callout
            blockquote: ({ children }) => (
                <blockquote className="border-l-2 border-indigo-500/60 pl-3 my-2 text-sm text-neutral-400 italic">
                    {children}
                </blockquote>
            ),
            // Inline code — pill style
            code: ({ children }) => (
                <code className="px-1.5 py-0.5 rounded-md bg-white/10 text-indigo-300 text-xs font-mono">
                    {children}
                </code>
            ),
            // Horizontal rule
            hr: () => <hr className="my-2 border-white/10" />,
        }}
    >
        {content}
    </ReactMarkdown>
);

// ─── Premium Custom Tooltip for Recharts ──────────────────────────────────────
const CustomTooltip = ({ active, payload, label }) => {
    if (active && payload && payload.length) {
        return (
            <div className="bg-black/80 backdrop-blur-md border border-white/10 rounded-xl p-3 shadow-2xl">
                <p className="text-xs text-white/50 mb-2 font-medium tracking-wider">{label}</p>
                {payload.map((entry, index) => (
                    <div key={index} className="flex items-center gap-3 mb-1 last:mb-0">
                        <div className="w-2 h-2 rounded-full" style={{ backgroundColor: entry.color }} />
                        <span className="text-sm font-medium text-white">
                            {entry.name.charAt(0).toUpperCase() + entry.name.slice(1)}: {formatCurrency(entry.value)}
                        </span>
                    </div>
                ))}
            </div>
        );
    }
    return null;
};

// Animation variants
const containerVariants = {
    hidden: { opacity: 0 },
    show: {
        opacity: 1,
        transition: { staggerChildren: 0.05, delayChildren: 0.1 }
    }
};

const itemVariants = {
    hidden: { opacity: 0, y: 20, scale: 0.98 },
    show: { opacity: 1, y: 0, scale: 1, transition: { type: "spring", stiffness: 200, damping: 20 } }
};

const formatPDFCurrency = (amount, currency = 'INR') => {
    const num = Number(amount) || 0;
    const absVal = Math.abs(num);
    const locale = currency === 'INR' ? 'en-IN' : 'en-US';
    const formatted = new Intl.NumberFormat(locale, {
        style: 'currency',
        currency,
        minimumFractionDigits: 0,
        maximumFractionDigits: 0,
    }).format(absVal).replace(/[\u00A0\u202F]/g, '');
    return num < 0 ? `-${formatted}` : formatted;
};

const formatPDFDate = (dateInput, dateFormat = 'DD/MM/YYYY') => {
    if (!dateInput) return '—';
    let dt;
    if (dateInput instanceof Date) {
        dt = dateInput;
    } else {
        const s = String(dateInput).trim();
        const dmy = s.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
        dt = dmy ? new Date(`${dmy[3]}-${dmy[2].padStart(2, '0')}-${dmy[1].padStart(2, '0')}`) : new Date(s);
    }
    if (isNaN(dt)) return '—';
    const d = String(dt.getDate()).padStart(2, '0');
    const m = String(dt.getMonth() + 1).padStart(2, '0');
    const y = dt.getFullYear();
    if (dateFormat === 'MM/DD/YYYY') return `${m}/${d}/${y}`;
    if (dateFormat === 'YYYY-MM-DD') return `${y}-${m}-${d}`;
    return `${d}/${m}/${y}`;
};

const hexToRgb = (hex) => {
    const clean = hex.replace('#', '');
    return [
        parseInt(clean.slice(0, 2), 16),
        parseInt(clean.slice(2, 4), 16),
        parseInt(clean.slice(4, 6), 16),
    ];
};

const drawCircularStamp = (doc, { cx, cy, radius = 14, color = '#0F172A', tiltDeg = -6, topText = '', centerText = '', bottomText = '' }) => {
    const [r, g, b] = hexToRgb(color);
    doc.saveGraphicsState();
    if (doc.GState) doc.setGState(new doc.GState({ opacity: 0.95 }));

    doc.setDrawColor(r, g, b);
    doc.setTextColor(r, g, b);
    doc.setFont('Roboto', 'bold');

    doc.setLineWidth(0.75);
    doc.circle(cx, cy, radius, 'S');
    doc.setLineWidth(0.25);
    doc.circle(cx, cy, radius * 0.91, 'S');

    doc.setLineDashPattern([1.0, 1.0], 0);
    doc.setLineWidth(0.25);
    doc.circle(cx, cy, radius * 0.67, 'S');
    doc.setLineDashPattern([], 0);

    const arcRadius = radius * 0.79;
    const drawArc = (text, isTop) => {
        if (!text) return;
        const chars = text.split('');
        const maxSweep = 110;
        const step = chars.length > 1 ? Math.min(9.5, maxSweep / (chars.length - 1)) : 0;
        const totalSpan = step * (chars.length - 1);
        doc.setFontSize(4.9);
        chars.forEach((ch, idx) => {
            const angleDeg = isTop
                ? (-90 + tiltDeg) - totalSpan / 2 + idx * step
                : (90 + tiltDeg) + totalSpan / 2 - idx * step;
            const rad = (angleDeg * Math.PI) / 180;
            const x = cx + arcRadius * Math.cos(rad);
            const y = cy + arcRadius * Math.sin(rad);
            const rot = isTop ? (-90 - angleDeg) : (90 - angleDeg);
            doc.text(ch, x, y, { angle: rot, align: 'center', baseline: 'middle' });
        });
    };

    drawArc(topText, true);
    drawArc(bottomText, false);

    const bannerW = radius * 2 + 2;
    const bannerH = 5.4;
    const bx = cx - bannerW / 2;
    const by = cy - bannerH / 2;

    doc.setFillColor(255, 255, 255);
    doc.setDrawColor(r, g, b);
    doc.setLineWidth(0.5);
    doc.rect(bx, by, bannerW, bannerH, 'FD');

    doc.setLineWidth(0.2);
    doc.rect(bx + 0.55, by + 0.55, bannerW - 1.1, bannerH - 1.1, 'S');

    let fontSize = 6.8;
    doc.setFont('Roboto', 'bold');
    doc.setFontSize(fontSize);
    while (fontSize > 4.6 && doc.getTextWidth(centerText) > bannerW - 5) {
        fontSize -= 0.2;
        doc.setFontSize(fontSize);
    }
    doc.setTextColor(r, g, b);
    doc.text(centerText, cx, cy + 0.2, { align: 'center', baseline: 'middle' });

    if (doc.GState) doc.setGState(new doc.GState({ opacity: 1.0 }));
    doc.restoreGraphicsState();
};

const Dashboard = () => {
    const { logout, user, selectedBusiness } = useContext(AuthContext);
    const { display } = useDisplay();
    const {
        rawSales, rawExpenses, rawReceivables,
        metrics: financialMetrics,
        dateRange, setDateRange,
        isLoading: financialLoading,
        aiGroundingPayload,
    } = useFinancialData();
    const navigate = useNavigate();
    
    // UI State
    const [isLoading, setIsLoading] = useState(true);
    const [showNotifications, setShowNotifications] = useState(false);

    // Inline AI Chat State
    const [aiOpen, setAiOpen] = useState(false);
    const [aiInput, setAiInput] = useState('');
    const [aiMessages, setAiMessages] = useState([]);
    const [aiLoading, setAiLoading] = useState(false);

    // Data States (Dashboard-specific, NOT metrics)
    const [forecast, setForecast] = useState(null);
    const [anomalies, setAnomalies] = useState([]);
    
    // Chart data derived from context's filtered arrays
    const [chartData, setChartData] = useState({
        revenueVsExpensesChart: [],
        revenueSparkline: [],
        expensesSparkline: [],
        profitSparkline: [],
        recentTransactions: []
    });

    const [monthlyGoal, setMonthlyGoal] = useState({ target: 0, current: 0, percentage: 0 });

    const getGreeting = () => {
        const hour = new Date().getHours();
        if (hour < 12) return "Good Morning";
        if (hour < 17) return "Good Afternoon";
        if (hour < 21) return "Good Evening";
        return "Good Night";
    };

    // ─── Smart chart bucket aggregation ─────────────────────────────────────────
    const aggregateBuckets = useCallback((dailyMap) => {
        const entries = Object.values(dailyMap).sort((a, b) => a.date.localeCompare(b.date));
        if (entries.length === 0) return [];

        const spanDays = entries.length;

        if (spanDays <= 60) {
            return entries.map(d => ({
                ...d,
                label: d.date.slice(5)
            }));
        } else if (spanDays <= 365) {
            const weeks = {};
            entries.forEach(d => {
                const dt = new Date(d.date);
                const day = dt.getDay();
                const diff = (day === 0 ? -6 : 1) - day;
                const weekStart = new Date(dt);
                weekStart.setDate(dt.getDate() + diff);
                const key = weekStart.toISOString().split('T')[0];
                if (!weeks[key]) weeks[key] = { date: key, label: key.slice(5), revenue: 0, expenses: 0, net: 0 };
                weeks[key].revenue += d.revenue;
                weeks[key].expenses += d.expenses;
                weeks[key].net += d.net;
            });
            return Object.values(weeks).sort((a, b) => a.date.localeCompare(b.date));
        } else {
            const months = {};
            entries.forEach(d => {
                const key = d.date.slice(0, 7);
                if (!months[key]) {
                    const [y, m] = key.split('-');
                    const label = formatDate(new Date(+y, +m - 1, 1));
                    months[key] = { date: key, label, revenue: 0, expenses: 0, net: 0 };
                }
                months[key].revenue += d.revenue;
                months[key].expenses += d.expenses;
                months[key].net += d.net;
            });
            return Object.values(months).sort((a, b) => a.date.localeCompare(b.date));
        }
    }, []);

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

    // ─── Derive charts, forecast, notifications from SSOT context data ──────────
    useEffect(() => {
        if (financialLoading) return;
        if (!selectedBusiness) {
            setIsLoading(false);
            return;
        }

        const sales = rawSales;
        const expenses = rawExpenses;
        const receivables = rawReceivables;
        const hasRealData = financialMetrics.hasRealData;

        if (hasRealData) {
            // ── Build chart data from context's filtered arrays ──────────
            const { startDate, endDate, filteredSales, filteredExpenses } = financialMetrics;
            const chartStartDate = new Date(startDate);
            chartStartDate.setHours(0, 0, 0, 0);
            const chartEndDate = new Date(endDate);
            chartEndDate.setHours(23, 59, 59, 999);

            const msPerDay = 1000 * 60 * 60 * 24;
            const spanDays = Math.ceil((chartEndDate - chartStartDate) / msPerDay) + 1;
            const maxDailyBuckets = 730;
            const bucketCount = Math.min(spanDays, maxDailyBuckets);

            const dailyData = {};
            for (let i = 0; i < bucketCount; i++) {
                const d = new Date(chartStartDate);
                d.setDate(d.getDate() + i);
                const dateKey = d.toISOString().split('T')[0];
                dailyData[dateKey] = { date: dateKey, revenue: 0, expenses: 0, net: 0 };
            }

            filteredSales.forEach(s => {
                const dateKey = toISO(s.date);
                if (dateKey && dailyData[dateKey]) dailyData[dateKey].revenue += (Number(s.amount) || 0);
            });
            filteredExpenses.forEach(e => {
                const dateKey = toISO(e.date);
                if (dateKey && dailyData[dateKey]) dailyData[dateKey].expenses += (Number(e.amount) || 0);
            });
            Object.values(dailyData).forEach(d => { d.net = d.revenue - d.expenses; });

            const chartArray = aggregateBuckets(dailyData);

            const combinedTxns = [
                ...filteredSales.map(s => ({ ...s, type: 'income' })),
                ...filteredExpenses.map(e => ({ ...e, type: 'expense' }))
            ].sort((a, b) => new Date(b.date) - new Date(a.date)).slice(0, 5);

            setChartData({
                revenueVsExpensesChart: chartArray,
                revenueSparkline: chartArray.map(d => ({ value: d.revenue })),
                expensesSparkline: chartArray.map(d => ({ value: d.expenses })),
                profitSparkline: chartArray.map(d => ({ value: d.net })),
                recentTransactions: combinedTxns
            });

            // ── Monthly Goal ────────────────────────────────────────────
            const now = new Date();
            const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);
            const startOfPrevMonth = new Date(now.getFullYear(), now.getMonth() - 1, 1);
            const currentMonthSales = sales.filter(s => new Date(s.date) >= startOfMonth).reduce((sum, s) => sum + (Number(s.amount) || 0), 0);
            const prevMonthSales = sales.filter(s => new Date(s.date) >= startOfPrevMonth && new Date(s.date) < startOfMonth).reduce((sum, s) => sum + (Number(s.amount) || 0), 0);
            const dynamicTarget = prevMonthSales > 0 ? prevMonthSales * 1.1 : (currentMonthSales > 0 ? currentMonthSales * 1.2 : 0);
            setMonthlyGoal({
                target: dynamicTarget,
                current: currentMonthSales,
                percentage: dynamicTarget > 0 ? Math.min(100, Math.round((currentMonthSales / dynamicTarget) * 100)) : 0
            });

            // ── Forecast ────────────────────────────────────────────────
            const ninetyDaysAgo = new Date();
            ninetyDaysAgo.setDate(ninetyDaysAgo.getDate() - 90);
            const recentSales = sales.filter(s => new Date(s.date) >= ninetyDaysAgo);
            const recentExpenses = expenses.filter(e => new Date(e.date) >= ninetyDaysAgo);
            const forecastSales = recentSales.length > 0 ? recentSales : sales;
            const forecastExpenses = recentExpenses.length > 0 ? recentExpenses : expenses;
            const forecastResult = calculateForecast(
                financialMetrics.cashBalance,
                forecastSales,
                forecastExpenses,
                [], [], [], {}
            );
            setForecast(forecastResult);

            // ── Notifications ───────────────────────────────────────────
            const alertsKey = `cashly_alerts_${user?.id}`;
            const readAlert = (suffix, fallback) => {
                try {
                    const raw = localStorage.getItem(`${alertsKey}_${suffix}`);
                    return raw !== null ? JSON.parse(raw) : fallback;
                } catch { return fallback; }
            };
            const notifs = {
                cashAlerts: readAlert('lowCash', true),
                overduePings: readAlert('overdue', true),
                weeklyReport: readAlert('weekly', false),
                systemUpdates: readAlert('system', false),
            };

            const newAnomalies = [];

            if (notifs.overduePings && financialMetrics.overdueCount > 0) {
                newAnomalies.push({
                    id: 'overdue', type: 'expense', title: 'Overdue Receivables',
                    message: `${financialMetrics.overdueCount} invoice(s) have passed their due date.`,
                    amount: financialMetrics.overdueTotal,
                    severity: 'danger', icon: '💸',
                    solution: 'Follow up with these clients immediately to improve cash flow.'
                });
            }

            if (notifs.systemUpdates && expenses.length > 0) {
                const avgExpense = expenses.reduce((sum, e) => sum + (Number(e.amount) || 0), 0) / expenses.length;
                const largeExpenses = expenses.filter(e => e.amount > avgExpense * 2.5);
                if (largeExpenses.length > 0) {
                    newAnomalies.push({ 
                        id: 'unusual', type: 'expense', title: 'Unusual Large Expenses', 
                        message: `${largeExpenses.length} expense(s) significantly above average detected.`,
                        amount: largeExpenses.reduce((s, e) => s + e.amount, 0),
                        severity: 'warning', icon: '📉',
                        solution: 'Review these transactions to ensure they were authorized.'
                    });
                }
            }

            if (notifs.cashAlerts && financialMetrics.runwayDays < 30) {
                newAnomalies.push({
                    id: 'low-cash', type: 'expense', title: 'Low Cash Runway',
                    message: `Your cash runway is projected to run out in ${Math.max(0, Math.round(financialMetrics.runwayDays))} days.`,
                    severity: 'danger', icon: '📉',
                    solution: 'Reduce expenses or accelerate receivables to extend your runway.'
                });
            }

            if (notifs.weeklyReport) {
                const sevenDaysAgo = new Date();
                sevenDaysAgo.setDate(sevenDaysAgo.getDate() - 7);
                const weeklySales = sales.filter(s => new Date(s.date) >= sevenDaysAgo).reduce((s, x) => s + (Number(x.amount) || 0), 0);
                const weeklyExp = expenses.filter(e => new Date(e.date) >= sevenDaysAgo).reduce((s, x) => s + (Number(x.amount) || 0), 0);
                const weeklyNet = weeklySales - weeklyExp;
                newAnomalies.push({
                    id: 'weekly', type: 'income', title: 'Weekly Summary',
                    message: `Your net profit for the last 7 days is ${weeklyNet >= 0 ? 'positive' : 'negative'}.`,
                    amount: Math.abs(weeklyNet),
                    severity: weeklyNet >= 0 ? 'success' : 'warning', icon: '📊',
                    solution: weeklyNet >= 0 ? 'Keep up the good work!' : 'Monitor expenses closely this week.'
                });
            }

            setAnomalies(newAnomalies);
        }
        setIsLoading(false);
    }, [financialLoading, financialMetrics, rawSales, rawExpenses, rawReceivables, selectedBusiness, user?.id, aggregateBuckets]);

    const handleFilterChange = (e) => {
        setDateRange(e.target.value);
    };

    // ─── Inline Dashboard AI Chat ────────────────────────────────────────────────
    // Sends the user's question to /api/ai/ask, passing real computed metrics
    // from the dashboard as context. The server's CashlyAgent then queries
    // the actual Supabase tables (sales, expenses, etc.) for the business,
    // so every answer is grounded in uploaded data — never fabricated.
    const handleAskAI = async (question) => {
        const q = (question || aiInput).trim();
        if (!q || aiLoading) return;

        const userMsg = { role: 'user', text: q };
        setAiMessages(prev => [...prev, userMsg]);
        setAiInput('');
        setAiLoading(true);
        setAiOpen(true);

        try {
            const businessId = selectedBusiness?._id || selectedBusiness?.id;

            const res = await api.post('/ai/ask', {
                query: q,
                businessId,
                currentCash: financialMetrics.cashBalance,
                systemContext: aiGroundingPayload,
                range: dateRange === '30days' ? '30d' : dateRange,
                metrics: {
                    cashBalance: financialMetrics.cashBalance,
                    burnRate: financialMetrics.dailyBurn,
                    dailyBurn30: financialMetrics.dailyBurn,
                    salesCount: financialMetrics.salesCount,
                    expensesCount: financialMetrics.expensesCount,
                    totalSales: financialMetrics.totalRevenue,
                    totalRevenue: financialMetrics.totalRevenue,
                    totalExpenses: financialMetrics.totalExpenses,
                    netProfit: financialMetrics.netProfit,
                    profitMargin: financialMetrics.profitMargin,
                    runwayDays: financialMetrics.runwayDays,
                    overdueTotal: financialMetrics.overdueTotal,
                    overdueCount: financialMetrics.overdueCount,
                    pendingTotal: financialMetrics.pendingTotal,
                    anomalyCount: anomalies.length,
                }
            });

            const aiText = res.data?.response || 'No response received.';
            setAiMessages(prev => [...prev, { role: 'ai', text: aiText }]);
        } catch (err) {
            console.error('Dashboard AI Error:', err);
            setAiMessages(prev => [...prev, {
                role: 'ai',
                text: 'Sorry, I could not connect to the AI service. Please check that the server is running.'
            }]);
        } finally {
            setAiLoading(false);
        }
    };

    const handleAskAIKeyDown = (e) => {
        if (e.key === 'Enter' && !e.shiftKey) {
            e.preventDefault();
            handleAskAI();
        }
    };

    const AI_QUICK_PROMPTS = [
        'Summarize my finances',
        "What's my burn rate?",
        'Any unusual expenses?',
        'How is my profit margin?',
    ];

    const handleExport = async () => {
        if (!financialMetrics.hasRealData) return;

        const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
        const pageW = doc.internal.pageSize.getWidth();
        const pageH = doc.internal.pageSize.getHeight();
        const margin = 14;
        const contentW = pageW - margin * 2;

        try {
            doc.addFileToVFS('Roboto-Regular.ttf', robotoBase64);
            doc.addFont('Roboto-Regular.ttf', 'Roboto', 'normal');
            doc.addFont('Roboto-Regular.ttf', 'Roboto', 'bold');
            doc.setFont('Roboto', 'normal');
        } catch (e) {
            console.error('Could not load Unicode font:', e);
        }

        const activeCurrency = display?.currency || 'INR';
        const activeDateFormat = display?.dateFormat || 'DD/MM/YYYY';
        const fmt = (val) => formatPDFCurrency(val, activeCurrency);
        const fmtDate = (d) => formatPDFDate(d, activeDateFormat);
        const issueDateStr = fmtDate(new Date());

        const loggedInUserName =
            user?.user_metadata?.full_name ||
            user?.user_metadata?.name ||
            user?.email?.split('@')[0] ||
            'Account User';
        const rawOwner =
            selectedBusiness?.owner_name ||
            selectedBusiness?.ownerName ||
            selectedBusiness?.owner ||
            display?.businessOwnerName ||
            'YOGESHWARAN V';
        const businessOwnerName = String(rawOwner).trim().toUpperCase();

        const periodLabel =
            dateRange === 'all' ? 'All Time' :
            dateRange === 'month' ? 'This Month' :
            dateRange === '90d' ? 'Past 90 Days' : 'Past 30 Days';

        const CURRENCY_LABELS = {
            INR: 'INR (₹)',
            USD: 'USD ($)',
            EUR: 'EUR (€)',
            GBP: 'GBP (£)',
        };
        const currencyDisplay = CURRENCY_LABELS[activeCurrency] || activeCurrency;

        const ensureSpace = (neededMm, y) => {
            if (y + neededMm > pageH - 22) {
                doc.addPage();
                return 20;
            }
            return y;
        };

        const drawSectionHeading = (title, y) => {
            const nextY = ensureSpace(24, y);
            doc.setFont('Roboto', 'bold');
            doc.setFontSize(11);
            doc.setTextColor(15, 23, 42);
            doc.text(title, margin, nextY);
            doc.setDrawColor(226, 232, 240);
            doc.setLineWidth(0.3);
            doc.line(margin, nextY + 2, pageW - margin, nextY + 2);
            return nextY + 6;
        };

        // A. Executive Banner & Document Control Header
        doc.setFillColor(15, 23, 42);
        doc.rect(0, 0, pageW, 28, 'F');

        doc.setFont('Roboto', 'bold');
        doc.setFontSize(18);
        doc.setTextColor(255, 255, 255);
        doc.text('CASHLY', margin, 13);

        doc.setFont('Roboto', 'normal');
        doc.setFontSize(10);
        doc.setTextColor(203, 213, 225);
        doc.text('FINANCIAL HEALTH REPORT', margin, 21);

        const badgeW = 28;
        const badgeX = pageW - margin - badgeW;
        doc.setFillColor(30, 41, 59);
        doc.setDrawColor(71, 85, 105);
        doc.setLineWidth(0.3);
        doc.roundedRect(badgeX, 9.5, badgeW, 7, 2, 2, 'FD');
        doc.setFont('Roboto', 'bold');
        doc.setFontSize(7.5);
        doc.setTextColor(248, 250, 252);
        doc.text('CONFIDENTIAL', badgeX + badgeW / 2, 14.1, { align: 'center' });

        autoTable(doc, {
            startY: 32,
            margin: { left: margin, right: margin },
            body: [
                [
                    `Business Owner: ${businessOwnerName}`,
                    `Account: ${loggedInUserName}`,
                    `Reporting Period: ${periodLabel}`
                ],
                [
                    `Date of Issue: ${issueDateStr}`,
                    `Accounting Basis: Cash & Accrual Split (SSOT)`,
                    `Base Currency: ${currencyDisplay}`
                ]
            ],
            theme: 'grid',
            showFoot: 'lastPage',
            styles: {
                font: 'Roboto',
                fontStyle: 'normal',
                fontSize: 8,
                cellPadding: 2.5,
                textColor: [51, 65, 85],
                lineColor: [226, 232, 240],
                lineWidth: 0.25,
                fillColor: [248, 250, 252]
            },
            pageBreak: 'auto',
            rowPageBreak: 'avoid'
        });

        let currentY = doc.lastAutoTable.finalY + 6;

        // B. Executive Diagnosis Callout Box
        const projected30 = forecast?.data?.[forecast.data.length - 1]?.predictedCashBalance ?? financialMetrics.cashBalance;
        const rev = financialMetrics.totalRevenue || 0;
        const exp = financialMetrics.totalExpenses || 0;
        const net = financialMetrics.netProfit || 0;
        const marginPct = financialMetrics.profitMargin || 0;
        const diagSentences = [
            `For ${periodLabel}, net profit stands at ${fmt(net)} (${marginPct}% operating margin) on ${fmt(rev)} revenue and ${fmt(exp)} expenses.`,
            `Current cash balance is ${fmt(financialMetrics.cashBalance)} with ${financialMetrics.runwayDays} days of runway (30-day projection: ${fmt(projected30)}).`,
            financialMetrics.overdueCount > 0
                ? `Receivables exposure includes ${financialMetrics.overdueCount} overdue invoice(s) totalling ${fmt(financialMetrics.overdueTotal)} requiring follow-up.`
                : `No overdue receivables are currently flagged across active client accounts.`
        ].join(' ');

        doc.setFont('Roboto', 'normal');
        doc.setFontSize(8.5);
        const diagLines = doc.splitTextToSize(diagSentences, contentW - 10);
        const boxH = Math.max(18, diagLines.length * 4.2 + 10);

        doc.setFillColor(248, 250, 252);
        doc.setDrawColor(226, 232, 240);
        doc.setLineWidth(0.3);
        doc.rect(margin, currentY, contentW, boxH, 'FD');
        doc.setFillColor(15, 23, 42);
        doc.rect(margin, currentY, 1.8, boxH, 'F');

        doc.setFont('Roboto', 'bold');
        doc.setFontSize(8.5);
        doc.setTextColor(15, 23, 42);
        doc.text('EXECUTIVE DIAGNOSIS', margin + 5, currentY + 5.5);

        doc.setFont('Roboto', 'normal');
        doc.setFontSize(8.5);
        doc.setTextColor(51, 65, 85);
        doc.text(diagLines, margin + 5, currentY + 10.5);

        currentY += boxH + 8;

        // C. Section I — Statement of Financial Vitals
        currentY = drawSectionHeading('I. Statement of Financial Vitals', currentY);
        const pctOfRev = (v) => (rev > 0 ? `${((v / rev) * 100).toFixed(1)}%` : '—');

        autoTable(doc, {
            startY: currentY,
            margin: { left: margin, right: margin },
            head: [['Indicator', 'Status', '% of Revenue', 'Value']],
            body: [
                ['Total Revenue', rev > 0 ? 'Healthy' : 'No Inflow', rev > 0 ? '100.0%' : '—', fmt(rev)],
                ['Total Expenses', 'Monitored', pctOfRev(exp), fmt(exp)],
                ['Net Profit', net >= 0 ? 'Positive' : 'Negative', pctOfRev(net), fmt(net)],
                ['Operating Profit Margin', marginPct > 0 ? 'Healthy' : 'Critical', '—', `${marginPct}%`]
            ],
            theme: 'striped',
            showFoot: 'lastPage',
            headStyles: { fillColor: [15, 23, 42], textColor: [255, 255, 255], font: 'Roboto', fontStyle: 'bold', fontSize: 8.5 },
            styles: { font: 'Roboto', fontStyle: 'normal', fontSize: 8.5, cellPadding: 3.5, textColor: [51, 65, 85], lineColor: [226, 232, 240] },
            alternateRowStyles: { fillColor: [248, 250, 252] },
            columnStyles: {
                0: { cellWidth: 66 },
                1: { cellWidth: 36 },
                2: { halign: 'right', cellWidth: 36 },
                3: { halign: 'right', cellWidth: 44 }
            },
            didParseCell: (data) => {
                if (data.section === 'body' && data.column.index === 1) {
                    const v = data.cell.raw;
                    if (v === 'Healthy' || v === 'Positive') data.cell.styles.textColor = [5, 150, 105];
                    else if (v === 'Monitored') data.cell.styles.textColor = [217, 119, 6];
                    else data.cell.styles.textColor = [220, 38, 38];
                }
            },
            pageBreak: 'auto',
            rowPageBreak: 'avoid'
        });

        currentY = doc.lastAutoTable.finalY + 8;

        // D. Section II — Liquidity Prognosis & 30-Day Cash Forecast
        currentY = drawSectionHeading('II. Liquidity Prognosis & 30-Day Cash Forecast', currentY);
        const reserveTarget = monthlyGoal?.target > 0 ? monthlyGoal.target : Math.round(financialMetrics.dailyBurn * 45);
        const reserveGap = Math.max(0, reserveTarget - financialMetrics.cashBalance);
        const fundedPct = reserveTarget > 0 ? Math.min(100, Math.round((financialMetrics.cashBalance / reserveTarget) * 100)) : 100;

        autoTable(doc, {
            startY: currentY,
            margin: { left: margin, right: margin },
            head: [['Liquidity Metric', 'Assessment / Basis', 'Value']],
            body: [
                ['Current Cash Balance', 'All-time cumulative inflows minus outflows', fmt(financialMetrics.cashBalance)],
                ['30-Day Projected Cash Balance', 'Trailing 90-day velocity forecast engine', fmt(projected30)],
                ['Dynamic Reserve Target', `${fundedPct}% funded against target benchmark`, fmt(reserveTarget)],
                ['Reserve Gap to Target', reserveGap > 0 ? 'Additional liquidity buffer required' : 'Target reserve fully funded', fmt(reserveGap)],
                ['Estimated Cash Runway', 'Based on trailing 30-day rolling daily burn', `${financialMetrics.runwayDays} Days`],
                ['Rolling Daily Burn Rate', 'Last 30 days expenses / 30', `${fmt(financialMetrics.dailyBurn)} / day`]
            ],
            theme: 'striped',
            showFoot: 'lastPage',
            headStyles: { fillColor: [15, 23, 42], textColor: [255, 255, 255], font: 'Roboto', fontStyle: 'bold', fontSize: 8.5 },
            styles: { font: 'Roboto', fontStyle: 'normal', fontSize: 8.5, cellPadding: 3.5, textColor: [51, 65, 85], lineColor: [226, 232, 240] },
            alternateRowStyles: { fillColor: [248, 250, 252] },
            columnStyles: {
                0: { cellWidth: 62 },
                1: { cellWidth: 76, textColor: [100, 116, 139] },
                2: { halign: 'right', cellWidth: 44 }
            },
            pageBreak: 'auto',
            rowPageBreak: 'avoid'
        });

        currentY = doc.lastAutoTable.finalY + 8;

        // E. Section III — Operating Expense Structure
        if (pageH - currentY - 18 < 55) {
            doc.addPage();
            currentY = 20;
        }
        currentY = drawSectionHeading('III. Operating Expense Structure', currentY);
        const expSource = financialMetrics.filteredExpenses || [];
        const catTotals = {};
        expSource.forEach(e => {
            const cat = (e.category || e.description || 'General').trim();
            catTotals[cat] = (catTotals[cat] || 0) + (Number(e.amount) || 0);
        });
        const sortedCats = Object.entries(catTotals).sort((a, b) => b[1] - a[1]);
        const topCats = sortedCats.slice(0, 6);
        const otherTotal = sortedCats.slice(6).reduce((s, [, v]) => s + v, 0);
        if (otherTotal > 0) topCats.push(['Other Operating', otherTotal]);

        const expRows = topCats.length > 0
            ? topCats.map(([cat, amt]) => [
                cat,
                'Operating',
                exp > 0 ? `${((amt / exp) * 100).toFixed(1)}%` : '0.0%',
                fmt(amt)
            ])
            : [['No Period Expenses Recorded', 'Operating', '0.0%', fmt(0)]];

        autoTable(doc, {
            startY: currentY,
            margin: { left: margin, right: margin },
            head: [['Expense Category', 'Cost Type', '% of Total Expenses', 'Amount']],
            body: expRows,
            foot: [['Total Operating Expenses', '', exp > 0 ? '100.0%' : '0.0%', fmt(exp)]],
            theme: 'striped',
            showFoot: 'lastPage',
            headStyles: { fillColor: [15, 23, 42], textColor: [255, 255, 255], font: 'Roboto', fontStyle: 'bold', fontSize: 8.5 },
            footStyles: { fillColor: [241, 245, 249], textColor: [15, 23, 42], font: 'Roboto', fontStyle: 'bold', fontSize: 8.5 },
            styles: { font: 'Roboto', fontStyle: 'normal', fontSize: 8.5, cellPadding: 3.5, textColor: [51, 65, 85], lineColor: [226, 232, 240] },
            alternateRowStyles: { fillColor: [248, 250, 252] },
            columnStyles: {
                0: { cellWidth: 66 },
                1: { cellWidth: 36 },
                2: { halign: 'right', cellWidth: 36 },
                3: { halign: 'right', cellWidth: 44 }
            },
            pageBreak: 'auto',
            rowPageBreak: 'avoid'
        });

        currentY = doc.lastAutoTable.finalY + 8;

        // F. Section IV — Risk Register & Warning Signs
        currentY = drawSectionHeading('IV. Risk Register & Warning Signs', currentY);
        const riskRows = [];
        if (financialMetrics.overdueCount > 0) {
            riskRows.push([
                'HIGH',
                'Overdue Receivables',
                `${financialMetrics.overdueCount} invoice(s) past expected payment date`,
                fmt(financialMetrics.overdueTotal)
            ]);
        }
        if (financialMetrics.runwayDays < 30) {
            riskRows.push([
                'CRITICAL',
                'Low Cash Runway',
                `Projected runway is ${financialMetrics.runwayDays} days at current burn`,
                fmt(financialMetrics.dailyBurn) + '/day'
            ]);
        }
        anomalies.forEach(a => {
            if (a.id === 'overdue' || a.id === 'low-cash') return;
            riskRows.push([
                a.severity === 'danger' ? 'HIGH' : a.severity === 'warning' ? 'MEDIUM' : 'INFO',
                a.title || 'Anomaly',
                a.message || '',
                a.amount ? fmt(a.amount) : '—'
            ]);
        });
        if (riskRows.length === 0) {
            riskRows.push(['LOW', 'No Critical Anomalies Detected', 'Operations and liquidity indicators remain stable.', fmt(0)]);
        }

        autoTable(doc, {
            startY: currentY,
            margin: { left: margin, right: margin },
            head: [['Severity', 'Risk / Anomaly Type', 'Observation', 'Financial Impact']],
            body: riskRows,
            theme: 'striped',
            showFoot: 'lastPage',
            headStyles: { fillColor: [15, 23, 42], textColor: [255, 255, 255], font: 'Roboto', fontStyle: 'bold', fontSize: 8.5 },
            styles: { font: 'Roboto', fontStyle: 'normal', fontSize: 8.5, cellPadding: 3.5, textColor: [51, 65, 85], lineColor: [226, 232, 240] },
            alternateRowStyles: { fillColor: [248, 250, 252] },
            columnStyles: {
                0: { cellWidth: 24 },
                1: { cellWidth: 44 },
                2: { cellWidth: 74 },
                3: { halign: 'right', cellWidth: 40 }
            },
            didParseCell: (data) => {
                if (data.section === 'body' && data.column.index === 0) {
                    const s = data.cell.raw;
                    if (s === 'CRITICAL' || s === 'HIGH') data.cell.styles.textColor = [220, 38, 38];
                    else if (s === 'MEDIUM') data.cell.styles.textColor = [217, 119, 6];
                    else data.cell.styles.textColor = [5, 150, 105];
                }
            },
            pageBreak: 'auto',
            rowPageBreak: 'avoid'
        });

        currentY = doc.lastAutoTable.finalY + 8;

        // G. Section V — Prioritized Executive Action Plan
        currentY = drawSectionHeading('V. Prioritized Executive Action Plan', currentY);
        const topCatName = topCats[0]?.[0] || 'Operating Expenses';
        const topCatAmt = topCats[0]?.[1] || exp;
        const actionRows = [
            [
                'P1',
                financialMetrics.overdueCount > 0
                    ? `Collect ${financialMetrics.overdueCount} overdue invoice(s) immediately`
                    : 'Maintain proactive receivables follow-up cadence',
                'Due Payers Hub',
                financialMetrics.overdueCount > 0 ? `+${fmt(financialMetrics.overdueTotal)} Inflow` : fmt(financialMetrics.pendingTotal)
            ],
            [
                'P2',
                reserveGap > 0
                    ? `Close reserve gap to reach ${fmt(reserveTarget)} target buffer`
                    : financialMetrics.runwayDays < 45
                        ? 'Extend cash runway above 45-day safety threshold'
                        : 'Preserve surplus liquidity above reserve benchmark',
                'Cash Reserves',
                reserveGap > 0 ? `${fmt(reserveGap)} Gap` : `${financialMetrics.runwayDays} Days Runway`
            ],
            [
                'P3',
                `Audit and reduce ${topCatName} spending by 10%`,
                topCatName,
                `+${fmt(Math.round(topCatAmt * 0.1))} Saved`
            ]
        ];

        autoTable(doc, {
            startY: currentY,
            margin: { left: margin, right: margin },
            head: [['Priority', 'Recommended Action', 'Target Area', 'Expected Liquidity Impact']],
            body: actionRows,
            theme: 'striped',
            showFoot: 'lastPage',
            headStyles: { fillColor: [15, 23, 42], textColor: [255, 255, 255], font: 'Roboto', fontStyle: 'bold', fontSize: 8.5 },
            styles: { font: 'Roboto', fontStyle: 'normal', fontSize: 8.5, cellPadding: 3.5, textColor: [51, 65, 85], lineColor: [226, 232, 240] },
            alternateRowStyles: { fillColor: [248, 250, 252] },
            columnStyles: {
                0: { cellWidth: 18 },
                1: { cellWidth: 82 },
                2: { cellWidth: 38 },
                3: { halign: 'right', cellWidth: 44 }
            },
            pageBreak: 'auto',
            rowPageBreak: 'avoid'
        });

        currentY = doc.lastAutoTable.finalY + 8;

        // H. Section VI — Curated Recent Transaction Ledger
        if (pageH - currentY < 70) {
            doc.addPage();
            currentY = 20;
        }
        currentY = drawSectionHeading('VI. Curated Recent Transaction Ledger', currentY);

        const allTxns = [
            ...rawSales.map(s => ({ ...s, txnType: 'Revenue' })),
            ...rawExpenses.map(e => ({ ...e, txnType: 'Expense' }))
        ].sort((a, b) => new Date(toISO(b.date) || b.date) - new Date(toISO(a.date) || a.date));

        const recent25 = allTxns.slice(0, 25);
        doc.setFont('Roboto', 'normal');
        doc.setFontSize(8);
        doc.setTextColor(100, 116, 139);
        doc.text(`Showing ${recent25.length} most recent entries out of ${allTxns.length} total processed transactions.`, margin, currentY);
        currentY += 4;

        const ledgerBody = recent25.map(t => [
            fmtDate(t.date),
            t.description || t.customer || t.vendor || 'Transaction',
            t.txnType === 'Expense' ? (t.category || 'Expense') : 'Revenue',
            `${t.txnType === 'Revenue' ? '+' : '-'}${fmt(Math.abs(Number(t.amount) || 0))}`
        ]);

        autoTable(doc, {
            startY: currentY,
            margin: { left: margin, right: margin },
            head: [['Date', 'Description', 'Category', 'Amount']],
            body: ledgerBody,
            theme: 'striped',
            showFoot: 'lastPage',
            headStyles: { fillColor: [15, 23, 42], textColor: [255, 255, 255], font: 'Roboto', fontStyle: 'bold', fontSize: 8.5 },
            styles: { font: 'Roboto', fontStyle: 'normal', fontSize: 7.8, cellPadding: { top: 1.6, right: 3, bottom: 1.6, left: 3 }, textColor: [51, 65, 85], lineColor: [226, 232, 240] },
            alternateRowStyles: { fillColor: [248, 250, 252] },
            columnStyles: {
                0: { cellWidth: 28 },
                1: { cellWidth: 74 },
                2: { cellWidth: 38 },
                3: { halign: 'right', cellWidth: 42 }
            },
            didParseCell: (data) => {
                if (data.section === 'body' && data.column.index === 3) {
                    const txt = String(data.cell.raw || '');
                    if (txt.startsWith('+')) data.cell.styles.textColor = [5, 150, 105];
                    else if (txt.startsWith('-')) data.cell.styles.textColor = [220, 38, 38];
                }
            },
            pageBreak: 'auto',
            rowPageBreak: 'avoid'
        });

        currentY = doc.lastAutoTable.finalY + 5;

        // I. Section VII — Basis of Preparation, Methodology & Executive Sign-Off (indivisible unit)
        const methodologyText =
            'Methodology: Cash Balance reflects all-time cumulative sales minus expenses. Rolling Daily Burn Rate is computed from trailing 30-day expenses divided by 30. Cash Runway equals Cash Balance divided by Rolling Daily Burn Rate (floored at 0, capped at 999 when burn is zero). Disclaimer: This is an automated Cashly Intelligence management report generated from uploaded records and does not constitute an audited statutory financial statement or formal tax advice.';

        doc.setFont('Roboto', 'normal');
        doc.setFontSize(7.5);
        const methLines = doc.splitTextToSize(methodologyText, contentW);
        const section7Height = 8 + (methLines.length * 3.4) + 4 + 42;

        if (currentY + section7Height > pageH - 18) {
            doc.addPage();
            currentY = 18;
        }

        currentY = drawSectionHeading('VII. Basis of Preparation, Methodology & Executive Sign-Off', currentY);

        doc.setFont('Roboto', 'normal');
        doc.setFontSize(7.5);
        doc.setTextColor(100, 116, 139);
        doc.text(methLines, margin, currentY);
        currentY += methLines.length * 3.4 + 4;

        const lineY = currentY + 32;
        const colW = contentW / 3;
        const centers = [
            margin + colW * 0.5,
            margin + colW * 1.5,
            margin + colW * 2.5
        ];
        const stampY = lineY - 17;

        drawCircularStamp(doc, {
            cx: centers[0],
            cy: stampY,
            radius: 14,
            color: '#0F172A',
            tiltDeg: -6,
            topText: 'CASHLY INTELLIGENCE',
            centerText: 'CASHLY',
            bottomText: 'OFFICIAL SEAL • VERIFIED'
        });

        drawCircularStamp(doc, {
            cx: centers[1],
            cy: stampY,
            radius: 14,
            color: '#1E3A8A',
            tiltDeg: -8,
            topText: 'AUTHORIZED SIGNATORY',
            centerText: businessOwnerName,
            bottomText: `VERIFIED • ${issueDateStr}`
        });

        doc.setFont('Roboto', 'bold');
        doc.setFontSize(10.5);
        doc.setTextColor(15, 23, 42);
        doc.text(issueDateStr, centers[2], lineY - 2.5, { align: 'center' });

        doc.setDrawColor(148, 163, 184);
        doc.setLineWidth(0.4);
        centers.forEach(cx => {
            doc.line(cx - 24, lineY, cx + 24, lineY);
        });

        const labels = [
            ['Cashly Intelligence', 'Automated Financial Engine'],
            [businessOwnerName, 'Business Owner & Signatory'],
            ['Date of Issue', 'Report Verification Date']
        ];
        centers.forEach((cx, idx) => {
            doc.setFont('Roboto', 'bold');
            doc.setFontSize(8.2);
            doc.setTextColor(15, 23, 42);
            doc.text(labels[idx][0], cx, lineY + 4, { align: 'center' });

            doc.setFont('Roboto', 'normal');
            doc.setFontSize(7.2);
            doc.setTextColor(100, 116, 139);
            doc.text(labels[idx][1], cx, lineY + 8, { align: 'center' });
        });

        // J. Dynamic Footer on Every Page
        const totalPages = doc.internal.getNumberOfPages();
        for (let i = 1; i <= totalPages; i++) {
            doc.setPage(i);
            doc.setDrawColor(226, 232, 240);
            doc.setLineWidth(0.3);
            doc.line(margin, pageH - 14, pageW - margin, pageH - 14);

            doc.setFont('Roboto', 'normal');
            doc.setFontSize(7.5);
            doc.setTextColor(100, 116, 139);
            doc.text(
                `Confidential Financial Health Report  •  ${loggedInUserName}  •  Powered by Cashly Intelligence`,
                margin,
                pageH - 9
            );
            doc.text(`Page ${i} of ${totalPages}`, pageW - margin, pageH - 9, { align: 'right' });
        }

        doc.save(`Cashly_Health_Report_${new Date().toISOString().split('T')[0]}.pdf`);
    };

    // --- NO BUSINESS SELECTED STATE ---
    if (!isLoading && !selectedBusiness) {
        return (
            <div className="flex h-screen w-full bg-[#09090b] overflow-hidden font-sans text-neutral-200">
                <Sidebar onLogout={logout} />
                <main className="flex-1 flex flex-col items-center justify-center p-8 text-center relative">
                    <Motion.div
                        initial={{ opacity: 0, scale: 0.9 }}
                        animate={{ opacity: 1, scale: 1 }}
                        transition={{ duration: 0.5, type: "spring" }}
                        className="flex flex-col items-center max-w-md"
                    >
                        <div className="p-6 bg-white/[0.02] border border-white/10 rounded-3xl mb-8 shadow-2xl relative overflow-hidden group">
                            <div className="absolute inset-0 bg-gradient-to-br from-indigo-500/20 to-purple-500/20 opacity-0 group-hover:opacity-100 transition-opacity duration-500" />
                            <Wallet className="w-12 h-12 text-indigo-400 relative z-10" />
                        </div>
                        <h2 className="text-3xl font-semibold text-white mb-3 tracking-tight">No business selected</h2>
                        <p className="text-neutral-400 mb-10 leading-relaxed">
                            Please create or select a business profile to load your financial dashboard.
                        </p>
                        <Motion.button
                            whileHover={{ scale: 1.02 }}
                            whileTap={{ scale: 0.98 }}
                            onClick={() => navigate('/settings')}
                            className="flex items-center gap-2 px-8 py-3.5 bg-white text-black hover:bg-neutral-200 rounded-xl font-medium transition-colors shadow-lg"
                        >
                            <ArrowRight className="w-5 h-5" /> Go to Settings
                        </Motion.button>
                    </Motion.div>
                </main>
            </div>
        );
    }

    // --- EMPTY STATE RENDERING ---
    if (!isLoading && !financialMetrics.hasRealData) {
        return (
            <div className="flex h-screen w-full bg-[#09090b] overflow-hidden font-sans text-neutral-200">
                <Sidebar onLogout={logout} />
                <main className="flex-1 flex flex-col items-center justify-center p-8 text-center relative">
                    <Motion.div 
                        initial={{ opacity: 0, scale: 0.9 }}
                        animate={{ opacity: 1, scale: 1 }}
                        transition={{ duration: 0.5, type: "spring" }}
                        className="flex flex-col items-center max-w-md"
                    >
                        <div className="p-6 bg-white/[0.02] border border-white/10 rounded-3xl mb-8 shadow-2xl relative overflow-hidden group">
                            <div className="absolute inset-0 bg-gradient-to-br from-indigo-500/20 to-purple-500/20 opacity-0 group-hover:opacity-100 transition-opacity duration-500" />
                            <Database className="w-12 h-12 text-indigo-400 relative z-10" />
                        </div>
                        <h2 className="text-3xl font-semibold text-white mb-3 tracking-tight">No financial data yet</h2>
                        <p className="text-neutral-400 mb-10 leading-relaxed">
                            Upload your financial records — sales, expenses, inventory, and receivables — to power your Cashly intelligence dashboard.
                        </p>
                        <Motion.button 
                            whileHover={{ scale: 1.02 }}
                            whileTap={{ scale: 0.98 }}
                            onClick={() => navigate('/upload')} 
                            className="flex items-center gap-2 px-8 py-3.5 bg-white text-black hover:bg-neutral-200 rounded-xl font-medium transition-colors shadow-lg"
                        >
                            <Upload className="w-5 h-5" /> Upload Data
                        </Motion.button>
                    </Motion.div>
                </main>
            </div>
        );
    }

    if (isLoading) {
        return (
            <div className="flex h-screen w-full bg-[#09090b] overflow-hidden font-sans text-neutral-200">
                <Sidebar onLogout={logout} />
                <main className="flex-1 flex flex-col items-center justify-center p-8 text-center">
                    <div className="w-8 h-8 border-2 border-indigo-500/30 border-t-indigo-500 rounded-full animate-spin mb-4" />
                    <p className="text-neutral-500 text-sm">Analyzing financial data...</p>
                </main>
            </div>
        );
    }

    const currentCash = financialMetrics.cashBalance;
    const runwayDays = financialMetrics.runwayDays;

    // Calculate REAL Forecast Accuracy based on historical volatility (Coefficient of Variation)
    const calculateAccuracyRate = () => {
        if (!financialMetrics.hasRealData || (rawSales.length === 0 && rawExpenses.length === 0)) return { rate: 0, sub: 'No Data' };
        
        const dailyFlows = {};
        [...rawSales.map(s => ({...s, type: 'in'})), ...rawExpenses.map(e => ({...e, type: 'out'}))].forEach(txn => {
            const dateStr = toISO(txn.date);
            if (!dateStr) return;
            if (!dailyFlows[dateStr]) dailyFlows[dateStr] = 0;
            dailyFlows[dateStr] += txn.type === 'in' ? Number(txn.amount) : -Number(txn.amount);
        });

        const flows = Object.values(dailyFlows);
        if (flows.length < 2) return { rate: 85, sub: 'Low Data Volume' };
        
        const mean = flows.reduce((a, b) => a + b, 0) / flows.length;
        const variance = flows.reduce((a, b) => a + Math.pow(b - mean, 2), 0) / flows.length;
        const stdDev = Math.sqrt(variance);
        const meanAbs = flows.reduce((a, b) => a + Math.abs(b), 0) / flows.length;
        if (meanAbs === 0) return { rate: 100, sub: 'Highly Predictable' };

        const cv = stdDev / meanAbs;
        let accuracy = 100 - (cv * 35);
        const finalRate = Math.min(98, Math.max(45, Math.round(accuracy)));
        
        let subText = 'Highly Predictable';
        if (finalRate < 60) subText = 'High Volatility';
        else if (finalRate < 80) subText = 'Moderate Variance';

        return { rate: finalRate, sub: subText };
    };
    const accuracyData = calculateAccuracyRate();

    return (
        <div className="flex h-screen w-full bg-[#09090b] overflow-hidden font-sans text-neutral-200 selection:bg-white/20">
            <Sidebar onLogout={logout} />

            <main className="flex-1 overflow-y-auto no-scrollbar relative p-6 lg:p-8 lg:px-12">
                {/* Background Ambient Glows */}
                <div className="absolute top-0 left-[20%] w-96 h-96 bg-indigo-500/5 blur-[120px] rounded-full pointer-events-none" />
                <div className="absolute top-[40%] right-0 w-[500px] h-[500px] bg-purple-500/5 blur-[150px] rounded-full pointer-events-none" />

                <Motion.div 
                    variants={containerVariants}
                    initial="hidden"
                    animate="show"
                    className="max-w-[1600px] mx-auto space-y-8 relative z-10"
                >
                    
                    {/* Header */}
                    <Motion.header variants={itemVariants} className="flex flex-col md:flex-row justify-between items-start md:items-center gap-6 pb-2">
                        <div>
                            <h1 className="text-2xl font-semibold text-white tracking-tight">
                                {getGreeting()}, {user?.user_metadata?.name?.split(' ')[0] || user?.email?.split('@')[0] || 'User'}! <span className="inline-block origin-bottom-right animate-[wave_2.5s_infinite]">👋</span>
                            </h1>
                            <p className="text-sm text-neutral-500 mt-1">Here's what's happening with your business today.</p>
                        </div>
                        
                        <div className="flex items-center gap-4 flex-wrap">
                            <div className="flex items-center gap-2 px-3 py-1.5 rounded-full bg-white/[0.03] border border-white/5">
                                <div className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
                                <span className="text-[11px] font-medium text-emerald-500 tracking-wide">LIVE DATA</span>
                            </div>
                            
                            <select 
                                value={dateRange}
                                onChange={handleFilterChange}
                                className="px-4 py-2 rounded-lg border border-white/10 bg-white/[0.02] text-sm text-neutral-300 hover:bg-white/[0.04] transition-colors cursor-pointer outline-none focus:border-white/20 appearance-none"
                            >
                                <option value="30days">Past 30 Days</option>
                                <option value="month">This Month</option>
                                <option value="all">All Time</option>
                            </select>

                            <div className="flex items-center gap-3 px-4 py-2 rounded-lg border border-white/10 bg-white/[0.02]">
                                <div className="p-1.5 rounded-md bg-white/5 text-neutral-300">
                                    <Wallet className="w-4 h-4" />
                                </div>
                                <div>
                                    <p className="text-[10px] text-neutral-500 font-medium tracking-wide uppercase">Cash Balance</p>
                                    <p className="text-sm font-semibold text-white">{formatCurrency(currentCash)}</p>
                                </div>
                            </div>

                            <Motion.button whileHover={{ scale: 1.05 }} whileTap={{ scale: 0.95 }} onClick={() => setShowNotifications(true)} className="p-2.5 rounded-lg border border-white/10 bg-white/[0.02] text-neutral-400 hover:bg-white/[0.05] hover:text-white transition-colors relative cursor-pointer">
                                <Bell className="w-4 h-4" />
                                {anomalies.length > 0 && (
                                    <span className="absolute -top-1 -right-1 w-2.5 h-2.5 rounded-full bg-rose-500 border-2 border-[#09090b]" />
                                )}
                            </Motion.button>

                            <Motion.button whileHover={{ scale: 1.02 }} whileTap={{ scale: 0.98 }} onClick={handleExport} className="flex items-center gap-2 px-5 py-2 rounded-lg bg-white text-black hover:bg-neutral-200 text-sm font-medium transition-colors shadow-lg cursor-pointer">
                                <Download className="w-4 h-4" /> Export
                            </Motion.button>
                        </div>
                    </Motion.header>

                    {/* Top Row: AI Panel & Runway */}
                    <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                        {/* Ask Cashly Intelligence — Inline Chat Panel */}
                        <Motion.div
                            variants={itemVariants}
                            className="lg:col-span-2 rounded-2xl backdrop-blur-2xl border border-white/10 bg-white/[0.02] p-6 flex flex-col relative overflow-hidden shadow-[0_8px_30px_rgba(0,0,0,0.5)] group transition-colors duration-500 hover:border-white/20 hover:bg-white/[0.03]"
                        >
                            {/* Animated background glow */}
                            <div className="absolute inset-0 bg-gradient-to-br from-indigo-500/10 to-purple-500/5 opacity-0 group-hover:opacity-100 transition-opacity duration-700 pointer-events-none" />
                            <div className="absolute right-0 top-0 bottom-0 w-[60%] pointer-events-none overflow-hidden">
                                <Motion.div
                                    animate={{ rotate: [0, 5, -5, 0], scale: [1, 1.05, 1] }}
                                    transition={{ repeat: Infinity, duration: 15, ease: 'linear' }}
                                    className="absolute -right-[20%] -top-[50%] w-full h-[200%] bg-[radial-gradient(ellipse_at_center,_var(--tw-gradient-stops))] from-indigo-500/10 via-purple-500/5 to-transparent blur-3xl opacity-60 group-hover:opacity-100 transition-opacity duration-700"
                                />
                            </div>

                            {/* Header row */}
                            <div className="flex items-center gap-4 relative z-10 mb-4">
                                <div className="p-3 bg-white/5 border border-white/10 rounded-xl text-indigo-400 shadow-[0_0_15px_rgba(99,102,241,0.2)] flex-shrink-0">
                                    <Sparkles className="w-5 h-5" />
                                </div>
                                <div className="flex-1">
                                    <div className="flex items-center gap-2">
                                        <h2 className="text-lg font-semibold text-transparent bg-clip-text bg-gradient-to-r from-white to-neutral-400">Ask Cashly Intelligence</h2>
                                        <span className="px-2 py-0.5 rounded border border-indigo-500/30 bg-indigo-500/10 text-indigo-300 text-[10px] font-bold tracking-wider">v2.0</span>
                                        {aiLoading && <div className="w-3.5 h-3.5 border-2 border-indigo-400/30 border-t-indigo-400 rounded-full animate-spin ml-1" />}
                                    </div>
                                    <p className="text-xs text-neutral-500 mt-0.5">Answers are based on your actual uploaded data.</p>
                                </div>
                                {aiMessages.length > 0 && (
                                    <button
                                        onClick={() => { setAiMessages([]); setAiOpen(false); }}
                                        className="text-[11px] text-neutral-500 hover:text-white transition-colors flex-shrink-0"
                                    >
                                        Clear
                                    </button>
                                )}
                            </div>

                            {/* Message thread */}
                            <AnimatePresence>
                                {aiOpen && aiMessages.length > 0 && (
                                    <Motion.div
                                        initial={{ opacity: 0, height: 0 }}
                                        animate={{ opacity: 1, height: 'auto' }}
                                        exit={{ opacity: 0, height: 0 }}
                                        transition={{ duration: 0.25 }}
                                        className="relative z-10 mb-4 max-h-56 overflow-y-auto space-y-3 pr-1 custom-scrollbar"
                                    >
                                        {aiMessages.map((msg, i) => (
                                            <Motion.div
                                                key={i}
                                                initial={{ opacity: 0, y: 8 }}
                                                animate={{ opacity: 1, y: 0 }}
                                                transition={{ delay: 0.05 }}
                                                className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}
                                            >
                                                <div className={`max-w-[88%] px-4 py-3 rounded-2xl text-sm leading-relaxed ${
                                                    msg.role === 'user'
                                                        ? 'bg-indigo-600 text-white rounded-br-none shadow-lg shadow-indigo-900/30'
                                                        : 'bg-white/[0.05] border border-white/10 text-neutral-200 rounded-bl-none'
                                                }`}>
                                                    {msg.role === 'user'
                                                        ? <span className="text-sm leading-relaxed">{msg.text}</span>
                                                        : <MarkdownMessage content={msg.text} />
                                                    }
                                                </div>
                                            </Motion.div>
                                        ))}
                                        {aiLoading && (
                                            <div className="flex justify-start">
                                                <div className="px-3.5 py-2.5 rounded-xl bg-white/[0.04] border border-white/10 flex items-center gap-2">
                                                    <span className="w-1.5 h-1.5 rounded-full bg-indigo-400 animate-bounce" style={{ animationDelay: '0ms' }} />
                                                    <span className="w-1.5 h-1.5 rounded-full bg-indigo-400 animate-bounce" style={{ animationDelay: '150ms' }} />
                                                    <span className="w-1.5 h-1.5 rounded-full bg-indigo-400 animate-bounce" style={{ animationDelay: '300ms' }} />
                                                </div>
                                            </div>
                                        )}
                                    </Motion.div>
                                )}
                            </AnimatePresence>

                            {/* Quick prompt chips — shown when chat is empty */}
                            {!aiOpen && (
                                <div className="flex flex-wrap gap-2 mb-4 relative z-10">
                                    {AI_QUICK_PROMPTS.map((p) => (
                                        <button
                                            key={p}
                                            onClick={() => handleAskAI(p)}
                                            className="px-3 py-1 rounded-full text-xs border border-white/10 bg-white/[0.03] text-neutral-400 hover:text-white hover:border-indigo-500/40 hover:bg-indigo-500/10 transition-all"
                                        >
                                            {p}
                                        </button>
                                    ))}
                                </div>
                            )}

                            {/* Input row */}
                            <div className="relative z-10 flex items-center bg-white/[0.03] border border-white/10 focus-within:border-indigo-500/40 transition-colors rounded-xl p-1.5 gap-2">
                                <input
                                    type="text"
                                    value={aiInput}
                                    onChange={(e) => setAiInput(e.target.value)}
                                    onKeyDown={handleAskAIKeyDown}
                                    onFocus={() => setAiOpen(true)}
                                    placeholder="Ask about your revenue, expenses, burn rate..."
                                    className="bg-transparent border-none outline-none flex-1 px-3 text-sm text-white placeholder-neutral-500"
                                    disabled={aiLoading}
                                />
                                <button
                                    onClick={() => handleAskAI()}
                                    disabled={!aiInput.trim() || aiLoading}
                                    className="p-2 rounded-lg bg-indigo-600 text-white hover:bg-indigo-500 disabled:opacity-40 disabled:cursor-not-allowed transition-colors flex-shrink-0"
                                >
                                    <ArrowRight className="w-4 h-4" />
                                </button>
                            </div>
                        </Motion.div>

                        {/* Estimated Cash Runway */}
                        <Motion.div variants={itemVariants} className="rounded-2xl bg-white/[0.02] backdrop-blur-2xl border border-white/10 p-6 flex flex-col justify-between hover:bg-white/[0.04] transition-all duration-500 relative overflow-hidden shadow-[0_8px_30px_rgba(0,0,0,0.5)] group hover:border-white/20 hover:-translate-y-1">
                            <div className="absolute top-0 right-0 w-32 h-32 bg-emerald-500/10 rounded-full blur-[50px] group-hover:bg-emerald-500/20 group-hover:scale-150 transition-all duration-700 pointer-events-none" />
                            <div className="flex justify-between items-start relative z-10">
                                <h3 className="text-sm text-neutral-400 font-medium flex items-center gap-2">
                                    Estimated Cash Runway
                                </h3>
                                <div className="p-2 rounded-lg bg-white/5 border border-white/10 text-neutral-300">
                                    <Calendar className="w-4 h-4" />
                                </div>
                            </div>
                            <div className="mt-2 relative z-10">
                                <p className="text-4xl font-semibold text-white tracking-tight">{runwayDays} <span className="text-base text-neutral-500 font-medium">days</span></p>
                                <p className="text-emerald-400 text-xs font-medium mt-2 flex items-center gap-1.5"><Shield className="w-3 h-3" /> Based on real burn rate</p>
                            </div>
                            <div className="mt-8 space-y-3 relative z-10">
                                <div className="flex justify-between text-xs text-neutral-400">
                                    <span>Dynamic Target</span>
                                    <span className="text-white font-medium">{formatCurrency(monthlyGoal.target)}</span>
                                </div>
                                <div className="h-1.5 w-full bg-black/40 rounded-full overflow-hidden border border-white/5">
                                    <Motion.div 
                                        initial={{ width: 0 }}
                                        animate={{ width: `${monthlyGoal.percentage}%` }}
                                        transition={{ duration: 1, ease: "easeOut", delay: 0.5 }}
                                        className="h-full bg-gradient-to-r from-emerald-500 to-teal-400 rounded-full" 
                                    />
                                </div>
                            </div>
                        </Motion.div>
                    </div>

                    {/* KPI Cards Row */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
                        {[
                            { 
                                label: 'Total Revenue', 
                                value: financialMetrics.totalRevenue, 
                                trend: financialMetrics.salesTrend, 
                                sparkline: chartData.revenueSparkline,
                                color: '#3b82f6',
                                inv: false 
                            },
                            { 
                                label: 'Total Expenses', 
                                value: financialMetrics.totalExpenses, 
                                trend: financialMetrics.expensesTrend, 
                                sparkline: chartData.expensesSparkline,
                                color: '#f43f5e',
                                inv: true 
                            },
                            { 
                                label: 'Net Profit', 
                                value: financialMetrics.netProfit, 
                                trend: financialMetrics.netProfit >= 0 ? financialMetrics.profitMargin : -financialMetrics.profitMargin, 
                                sparkline: chartData.profitSparkline,
                                color: '#10b981',
                                inv: false,
                                isMarginTrend: true
                            }
                        ].map((kpi, i) => {
                            const isPositive = kpi.inv ? kpi.trend <= 0 : kpi.trend >= 0;
                            return (
                                <Motion.div key={i} variants={itemVariants} whileHover={{ y: -6, scale: 1.02 }} className="rounded-2xl bg-white/[0.02] backdrop-blur-2xl border border-white/10 p-6 flex flex-col overflow-hidden relative group transition-all duration-500 hover:border-white/20 hover:bg-white/[0.04] shadow-[0_8px_30px_rgba(0,0,0,0.3)] hover:shadow-[0_15px_40px_rgba(0,0,0,0.6)]">
                                    <div className="absolute inset-0 bg-gradient-to-br from-indigo-500/0 to-indigo-500/5 opacity-0 group-hover:opacity-100 transition-opacity duration-500 pointer-events-none" />
                                    <div className="flex justify-between items-start mb-4 relative z-10">
                                        <h3 className="text-sm text-neutral-400 font-medium">{kpi.label}</h3>
                                        <span className={`flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-medium border ${isPositive ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/20' : 'bg-rose-500/10 text-rose-400 border-rose-500/20'}`}>
                                            {isPositive ? '↑' : '↓'} {Math.abs(kpi.trend)}{kpi.isMarginTrend ? '%' : '%'}
                                        </span>
                                    </div>
                                    <p className="text-2xl font-semibold text-white tracking-tight relative z-10">{formatCurrency(kpi.value)}</p>
                                    <p className="text-xs text-neutral-500 mt-1 relative z-10">in selected period</p>
                                    <div className="absolute bottom-0 left-0 right-0 h-16 opacity-30 group-hover:opacity-60 transition-opacity duration-500">
                                        <ResponsiveContainer width="100%" height="100%">
                                            <LineChart data={kpi.sparkline}>
                                                <Line type="monotone" dataKey="value" stroke={kpi.color} strokeWidth={2} dot={false} isAnimationActive={true} animationDuration={1500} />
                                            </LineChart>
                                        </ResponsiveContainer>
                                    </div>
                                </Motion.div>
                            );
                        })}

                        {/* Profit Margin (Radial) */}
                        <Motion.div variants={itemVariants} whileHover={{ y: -6, scale: 1.02 }} className="rounded-2xl bg-white/[0.02] backdrop-blur-2xl border border-white/10 p-6 flex justify-between items-center group transition-all duration-500 hover:border-white/20 hover:bg-white/[0.04] shadow-[0_8px_30px_rgba(0,0,0,0.3)] hover:shadow-[0_15px_40px_rgba(0,0,0,0.6)] relative overflow-hidden">
                            <div className="absolute inset-0 bg-gradient-to-br from-emerald-500/0 to-emerald-500/5 opacity-0 group-hover:opacity-100 transition-opacity duration-500 pointer-events-none" />
                            <div>
                                <h3 className="text-sm text-neutral-400 font-medium mb-3">Profit Margin</h3>
                                <p className="text-2xl font-semibold text-white tracking-tight">{financialMetrics.profitMargin}%</p>
                                <p className="text-xs text-neutral-500 mt-1">in selected period</p>
                            </div>
                            <div className="relative w-16 h-16 flex items-center justify-center group-hover:scale-105 transition-transform duration-300">
                                <svg className="w-full h-full transform -rotate-90">
                                    <circle cx="32" cy="32" r="28" fill="none" stroke="rgba(255,255,255,0.05)" strokeWidth="6" />
                                    <Motion.circle 
                                        cx="32" cy="32" r="28" 
                                        fill="none" 
                                        stroke="#10b981" 
                                        strokeWidth="6" 
                                        strokeLinecap="round"
                                        strokeDasharray="175" 
                                        initial={{ strokeDashoffset: 175 }}
                                        animate={{ strokeDashoffset: 175 - (175 * Number(financialMetrics.profitMargin)) / 100 }} 
                                        transition={{ duration: 1.5, ease: "easeOut", delay: 0.5 }}
                                    />
                                </svg>
                                <span className="absolute text-xs font-semibold text-white">{Math.round(Number(financialMetrics.profitMargin))}%</span>
                            </div>
                        </Motion.div>
                    </div>

                    {/* Charts Row */}
                    <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 h-[420px]">
                        {/* Cash Flow Trend */}
                        <Motion.div variants={itemVariants} className="rounded-2xl bg-white/[0.02] backdrop-blur-2xl border border-white/10 p-6 flex flex-col transition-all duration-500 hover:border-white/20 hover:bg-white/[0.03] shadow-[0_8px_30px_rgba(0,0,0,0.3)] hover:shadow-[0_15px_40px_rgba(0,0,0,0.6)] group">
                            <div className="flex justify-between items-start mb-6">
                                <div>
                                    <h3 className="text-sm text-neutral-300 font-medium">Cash Flow Trend</h3>
                                    <div className="flex gap-4 mt-3 text-xs">
                                        <span className="flex items-center gap-2 text-neutral-400"><div className="w-2 h-2 rounded-full bg-emerald-500 shadow-[0_0_8px_rgba(16,185,129,0.5)]" /> Inflow</span>
                                        <span className="flex items-center gap-2 text-neutral-400"><div className="w-2 h-2 rounded-full bg-rose-500 shadow-[0_0_8px_rgba(244,63,94,0.5)]" /> Outflow</span>
                                    </div>
                                </div>
                                <span className="text-xs text-neutral-400 bg-white/5 border border-white/10 px-2.5 py-1 rounded-md">{dateRange === 'all' ? 'All Time' : (dateRange === 'month' ? 'This Month' : 'Past 30 Days')}</span>
                            </div>
                            <div className="mb-4">
                                <p className="text-3xl font-semibold text-white tracking-tight">{formatCurrency(financialMetrics.netProfit)}</p>
                                <p className="text-xs text-neutral-500 mt-1">Net Cash Flow</p>
                            </div>
                            <div className="flex-1 min-h-0 relative z-10">
                                <ResponsiveContainer width="100%" height="100%">
                                    <AreaChart data={chartData.revenueVsExpensesChart} margin={{ top: 10, right: 0, left: -20, bottom: 0 }}>
                                        <defs>
                                            <linearGradient id="colorIn" x1="0" y1="0" x2="0" y2="1">
                                                <stop offset="5%" stopColor="#10b981" stopOpacity={0.6} />
                                                <stop offset="95%" stopColor="#10b981" stopOpacity={0.05} />
                                            </linearGradient>
                                            <linearGradient id="colorOut" x1="0" y1="0" x2="0" y2="1">
                                                <stop offset="5%" stopColor="#f43f5e" stopOpacity={0.6} />
                                                <stop offset="95%" stopColor="#f43f5e" stopOpacity={0.05} />
                                            </linearGradient>
                                        </defs>
                                        <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="rgba(255,255,255,0.02)" />
                                        <XAxis dataKey="label" tick={{ fontSize: 10, fill: '#737373' }} axisLine={false} tickLine={false} dy={10} interval="preserveStartEnd" />
                                        <YAxis tick={{ fontSize: 10, fill: '#737373' }} axisLine={false} tickLine={false} tickFormatter={(v) => v >= 100000 ? `${(v/100000).toFixed(1)}L` : v >= 1000 ? `${(v/1000).toFixed(0)}k` : v} />
                                        <Tooltip content={<CustomTooltip />} cursor={{ stroke: 'rgba(255,255,255,0.1)', strokeWidth: 1, strokeDasharray: '3 3' }} />
                                        <Area type="monotone" dataKey="revenue" stroke="#10b981" strokeWidth={3} fill="url(#colorIn)" animationDuration={1500} />
                                        <Area type="monotone" dataKey="expenses" stroke="#f43f5e" strokeWidth={3} fill="url(#colorOut)" animationDuration={1500} />
                                     </AreaChart>
                                </ResponsiveContainer>
                            </div>
                        </Motion.div>

                        {/* AI Cash Forecast */}
                        <Motion.div variants={itemVariants} className="rounded-2xl bg-white/[0.02] backdrop-blur-2xl border border-white/10 p-6 flex flex-col transition-all duration-500 hover:border-white/20 hover:bg-white/[0.03] shadow-[0_8px_30px_rgba(0,0,0,0.3)] hover:shadow-[0_15px_40px_rgba(0,0,0,0.6)] group">
                            <div className="flex justify-between items-start mb-6">
                                <div>
                                    <h3 className="text-sm text-neutral-300 font-medium">AI Cash Forecast</h3>
                                    <p className="text-xs text-indigo-400 mt-1">Based on Historical Data</p>
                                </div>
                                <span className="flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-indigo-500/10 border border-indigo-500/20 text-[10px] text-indigo-300 font-medium shadow-[0_0_15px_rgba(99,102,241,0.2)]">
                                    <div className="w-1.5 h-1.5 rounded-full bg-indigo-400 animate-pulse" /> Projection Active
                                </span>
                            </div>
                            <div className="mb-4">
                                <p className="text-3xl font-semibold text-white tracking-tight">{formatCurrency(forecast?.data?.[forecast.data.length - 1]?.predictedCashBalance || 0)}</p>
                                <p className="text-xs text-neutral-500 mt-1">Projected 30-Day Balance</p>
                            </div>
                            <div className="flex-1 min-h-0 relative z-10">
                                {forecast?.data && forecast.data.length > 0 ? (
                                    <ResponsiveContainer width="100%" height="100%">
                                        <LineChart data={forecast.data} margin={{ top: 10, right: 10, left: -20, bottom: 0 }}>
                                            <defs>
                                                <linearGradient id="forecastLine" x1="0" y1="0" x2="1" y2="0">
                                                    <stop offset="0%" stopColor="#6366f1" />
                                                    <stop offset="100%" stopColor="#a855f7" />
                                                </linearGradient>
                                            </defs>
                                            <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="rgba(255,255,255,0.05)" />
                                            <XAxis dataKey="day" tick={{ fontSize: 10, fill: '#737373' }} axisLine={false} tickLine={false} dy={10} />
                                            <YAxis tick={{ fontSize: 10, fill: '#737373' }} axisLine={false} tickLine={false} tickFormatter={(v) => `${(v / 1000).toFixed(0)}k`} />
                                            <Tooltip content={<CustomTooltip />} cursor={{ stroke: 'rgba(255,255,255,0.1)', strokeWidth: 1, strokeDasharray: '3 3' }} />
                                            <Line type="monotone" dataKey="predictedCashBalance" stroke="url(#forecastLine)" strokeWidth={3} dot={{ r: 0 }} activeDot={{ r: 4, fill: '#a855f7' }} animationDuration={2000} />
                                        </LineChart>
                                    </ResponsiveContainer>
                                ) : (
                                    <div className="w-full h-full flex flex-col items-center justify-center text-sm text-neutral-500 bg-white/[0.01] rounded-xl border border-dashed border-white/10">
                                        <Database className="w-6 h-6 mb-2 opacity-50" />
                                        Forecast unavailable (Need more data)
                                    </div>
                                )}
                            </div>
                        </Motion.div>

                        {/* Recent Honest Data */}
                        <Motion.div variants={itemVariants} className="rounded-2xl bg-white/[0.02] backdrop-blur-2xl border border-white/10 p-6 flex flex-col overflow-hidden hover:border-white/20 transition-all duration-500 hover:bg-white/[0.03] shadow-[0_8px_30px_rgba(0,0,0,0.3)] hover:shadow-[0_15px_40px_rgba(0,0,0,0.6)] group">
                            <div className="flex justify-between items-center mb-6 border-b border-white/5 pb-4">
                                <h3 className="text-sm text-neutral-300 font-medium">Recent Transactions</h3>
                                <button onClick={() => navigate('/income')} className="text-xs text-neutral-400 hover:text-white flex items-center gap-1 transition-colors">
                                    View All <ArrowRight className="w-3 h-3" />
                                </button>
                            </div>
                            <div className="flex-1 overflow-y-auto space-y-2 pr-2 custom-scrollbar">
                                {chartData.recentTransactions.length > 0 ? chartData.recentTransactions.map((txn, idx) => (
                                    <Motion.div 
                                        initial={{ opacity: 0, x: -10 }}
                                        animate={{ opacity: 1, x: 0 }}
                                        transition={{ delay: idx * 0.1 + 0.5 }}
                                        key={idx} 
                                        className="flex items-center justify-between p-3 rounded-xl hover:bg-white/5 transition-colors cursor-default"
                                    >
                                        <div className="flex items-center gap-3.5">
                                            <div className={`p-2 rounded-lg bg-white/5 border ${txn.type === 'income' ? 'border-emerald-500/20 text-emerald-400' : 'border-neutral-500/20 text-neutral-400'}`}>
                                                {txn.type === 'income' ? <ArrowUpRight className="w-4 h-4" /> : <ArrowDownCircle className="w-4 h-4" />}
                                            </div>
                                            <div>
                                                <p className="text-sm text-white font-medium truncate max-w-[120px]" title={txn.description || txn.customer || txn.vendor || 'Transaction'}>{txn.description || txn.customer || txn.vendor || 'Transaction'}</p>
                                                <p className="text-[11px] text-neutral-500 mt-0.5 font-medium">{formatDate(txn.date)}</p>
                                            </div>
                                        </div>
                                        <span className={`text-sm font-semibold tracking-tight ${txn.type === 'income' ? 'text-emerald-400' : 'text-white'}`}>
                                            {txn.type === 'income' ? '+' : '-'}{formatCurrency(txn.amount)}
                                        </span>
                                    </Motion.div>
                                )) : (
                                    <div className="text-center text-neutral-500 text-sm mt-8">No recent transactions.</div>
                                )}
                            </div>
                        </Motion.div>
                    </div>

                    {/* Performance Metrics */}
                    <Motion.div variants={itemVariants} className="pt-4">
                        <div className="mb-5 flex items-center gap-3">
                            <h2 className="text-base font-semibold text-white">System Telemetry</h2>
                            <span className="px-2 py-0.5 rounded text-[10px] font-medium bg-white/5 text-neutral-400 border border-white/10">Real-time</span>
                        </div>
                        <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-4">
                            {[
                                { label: 'Data Coverage', value: financialMetrics.salesCount + financialMetrics.expensesCount, sub: 'Records Parsed', icon: Shield, color: 'text-blue-400', bg: 'bg-blue-500/10' },
                                { label: 'Rolling Burn', value: formatCurrency(financialMetrics.dailyBurn), sub: 'Last 30D Avg', icon: Flame, color: 'text-rose-400', bg: 'bg-rose-500/10' },
                                { 
                                    label: 'Forecast Accuracy', 
                                    value: `${accuracyData.rate}%`, 
                                    sub: accuracyData.sub, 
                                    icon: Target, 
                                    color: 'text-indigo-400', 
                                    bg: 'bg-indigo-500/10' 
                                },
                                { label: 'Anomaly Alerts', value: anomalies.length, sub: anomalies.length > 0 ? 'Requires Attention' : 'All Clear', icon: AlertTriangle, color: anomalies.length > 0 ? 'text-amber-400' : 'text-emerald-400', bg: anomalies.length > 0 ? 'bg-amber-500/10' : 'bg-emerald-500/10' }
                            ].map((m, i) => (
                                <Motion.div key={i} whileHover={{ scale: 1.02 }} className="rounded-xl bg-white/[0.02] border border-white/10 p-5 flex justify-between items-center transition-colors hover:bg-white/[0.04]">
                                    <div>
                                        <p className="text-xs text-neutral-400 font-medium mb-1">{m.label}</p>
                                        <p className="text-lg font-semibold text-white tracking-tight">{m.value}</p>
                                        <p className="text-[10px] text-neutral-500 mt-1">{m.sub}</p>
                                    </div>
                                    <div className={`p-2.5 rounded-xl ${m.bg} ${m.color}`}>
                                        <m.icon className="w-5 h-5" />
                                    </div>
                                </Motion.div>
                            ))}

                            {/* Monthly Goal Progress */}
                            <Motion.div whileHover={{ scale: 1.02 }} className="rounded-xl bg-white/[0.02] border border-white/10 p-5 flex flex-col justify-between transition-colors hover:bg-white/[0.04]">
                                <div className="flex justify-between items-start mb-3">
                                    <div>
                                        <p className="text-xs text-neutral-400 font-medium mb-1">Monthly Goal Progress</p>
                                        <p className="text-lg font-semibold text-white tracking-tight">{monthlyGoal.target === 0 ? '0' : monthlyGoal.percentage}%</p>
                                        <p className="text-[10px] text-neutral-500 mt-1">{monthlyGoal.target === 0 ? 'No Goal Set' : 'Completed'}</p>
                                    </div>
                                    <div className="p-2.5 rounded-xl bg-emerald-500/10 text-emerald-400">
                                        <Target className="w-5 h-5" />
                                    </div>
                                </div>
                                <div className="w-full h-1.5 bg-black/40 border border-white/5 rounded-full overflow-hidden">
                                    <Motion.div 
                                        initial={{ width: 0 }}
                                        animate={{ width: `${monthlyGoal.percentage}%` }}
                                        transition={{ duration: 1, delay: 0.8 }}
                                        className="h-full bg-emerald-500 rounded-full" 
                                    />
                                </div>
                            </Motion.div>
                        </div>
                    </Motion.div>

                </Motion.div>
            </main>
            
            <NotificationPanel isOpen={showNotifications} onClose={() => setShowNotifications(false)} notifications={anomalies} />
        </div>
    );
};

export default Dashboard;
