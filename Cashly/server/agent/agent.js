const OpenAI = require('openai');
const { tools, toolDescriptions } = require('./tools');

let client = null;
let modelName = "meta-llama/llama-3.2-3b-instruct:free";

const initClient = () => {
    const orKey = process.env.OPENROUTER_API_KEY || process.env.BACKUP_OPENROUTER_API_KEY;
    if (orKey && orKey.startsWith('sk-or-v1-')) {
        modelName = "meta-llama/llama-3.2-3b-instruct:free";
        return new OpenAI({
            baseURL: "https://openrouter.ai/api/v1",
            apiKey: orKey,
            defaultHeaders: { "HTTP-Referer": "http://localhost:3000", "X-Title": "Cashly" }
        });
    }
    const groqKey = process.env.GROQ_API_KEY;
    if (groqKey && groqKey.startsWith('gsk_')) {
        modelName = "llama3-8b-8192";
        return new OpenAI({ baseURL: "https://api.groq.com/openai/v1", apiKey: groqKey });
    }
    const geminiKey = process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY;
    if (geminiKey) {
        modelName = "gemini-1.5-flash";
        return new OpenAI({ baseURL: "https://generativelanguage.googleapis.com/v1beta/openai/", apiKey: geminiKey });
    }
    return null;
};

client = initClient();

class CashlyAgent {
    constructor() {
        this.tools = tools;
        this.toolDescriptions = toolDescriptions;
        this.steps = [];
        this.context = {};
    }

    isFinanceRelated(query) {
        if (!query) return false;
        const q = query.toLowerCase().trim();
        const financeKeywords = [
            'cash', 'flow', 'money', 'profit', 'loss', 'revenue', 'income', 'expense',
            'cost', 'budget', 'sales', 'sell', 'sold', 'buy', 'purchase', 'payment',
            'invoice', 'receivable', 'payable', 'debt', 'owe', 'credit', 'debit',
            'tax', 'gst', 'vat', 'margin', 'roi', 'return', 'investment', 'invest',
            'forecast', 'predict', 'projection', 'trend', 'growth', 'decline',
            'business', 'company', 'financial', 'finance', 'account', 'accounting',
            'balance', 'sheet', 'statement', 'report', 'analysis', 'analyze',
            'inventory', 'stock', 'customer', 'vendor', 'supplier', 'client',
            'transaction', 'transfer', 'bank', 'loan', 'interest', 'rate',
            'save', 'saving', 'spend', 'spending', 'cut', 'reduce', 'increase',
            'how much', 'total', 'sum', 'average', 'mean', 'highest', 'lowest',
            'top', 'best', 'worst', 'performance', 'metric', 'kpi', 'indicator',
            'risk', 'danger', 'warning', 'alert', 'issue', 'problem', 'opportunity',
            'strategy', 'plan', 'goal', 'target', 'runway', 'burn', 'rate',
            'collection', 'collect', 'due', 'overdue', 'pending', 'outstanding',
            'liquidity', 'solvency', 'asset', 'liability', 'equity',
            'price', 'pricing', 'discount', 'markup', 'amount', 'value', 'worth',
            'category', 'breakdown', 'summary', 'overview', 'health', 'status',
            'calculate', 'computation', 'formula', 'percentage', 'ratio',
            'monthly', 'weekly', 'daily', 'yearly', 'annual', 'quarter',
            'compare', 'comparison', 'versus', 'vs', 'difference', 'change',
            'rupee', 'rupees', '₹', 'inr', 'dollar', '$', 'currency',
            'salary', 'wage', 'payroll', 'employee', 'overhead', 'fixed', 'variable',
            'product', 'service', 'order', 'billing', 'receipt', 'voucher',
            'earning', 'earnings', 'net', 'gross', 'deduction', 'receivables',
            'why', 'negative', 'positive', 'high', 'low',
            'cashly', 'project', 'dashboard', 'upload', 'reconcile', 'reconciliation',
            'situation', 'export', 'pdf', 'csv', 'settings', 'feature', 'page',
            'chart', 'graph', 'analytics', 'copilot', 'ai', 'explain', 'tell', 'show', 'give'
        ];
        const greetings = ['hi', 'hello', 'hey', 'start', 'help', 'who are you', 'what can you do', 'clear', 'reset'];
        const hasFinanceKeyword = financeKeywords.some(keyword => q.includes(keyword));
        const isGreeting = greetings.some(g => q.includes(g));
        return hasFinanceKeyword || isGreeting;
    }

    async executeTool(toolName, params = {}) {
        const tool = this.tools[toolName];
        if (!tool) return { error: `Tool ${toolName} not found` };
        try {
            return await tool(params);
        } catch (error) {
            console.error(`Tool execution error [${toolName}]:`, error);
            return { error: error.message };
        }
    }

    async planTools(query) {
        const q = query.toLowerCase();
        const toolsToUse = [];

        const isAnalytical = q.includes('why') || q.includes('reason') || q.includes('explain') ||
            q.includes('breakdown') || q.includes('compare') || q.includes('trend');

        if (q.includes('receivable') || q.includes('owed') || q.includes('pending') ||
            q.includes('collect') || q.includes('invoice') || q.includes('debtor') ||
            q.includes('outstanding') || q.includes('overdue') || q.includes('who owes') ||
            q.includes('customer') || q.includes('client')) {
            toolsToUse.push('getReceivables');
        }

        if (q.includes('expense') || q.includes('cost') || q.includes('spending') ||
            q.includes('reduce') || q.includes('cut') || q.includes('save') ||
            q.includes('spend') || q.includes('overhead') || q.includes('budget') ||
            q.includes('highest expense') || q.includes('category')) {
            toolsToUse.push('getExpensesData');
        }

        if (q.includes('sales') || q.includes('revenue') || q.includes('income') ||
            q.includes('earning') || q.includes('sell') || q.includes('sold') ||
            q.includes('growth') || q.includes('top product') || q.includes('best selling')) {
            toolsToUse.push('getSalesData');
        }

        if (q.includes('inventory') || q.includes('stock') || q.includes('item') ||
            q.includes('product') || q.includes('supply')) {
            toolsToUse.push('getInventoryData');
        }

        if (q.includes('risk') || q.includes('danger') || q.includes('warning') ||
            q.includes('issue') || q.includes('problem') || q.includes('alert') ||
            q.includes('concern') || q.includes('worry') || q.includes('threat')) {
            toolsToUse.push('analyzeRisks');
        }

        if (q.includes('cash flow') || q.includes('profit') || q.includes('overview') ||
            q.includes('summary') || q.includes('overall') || q.includes('health') ||
            q.includes('how is my') || q.includes('how am i') || q.includes('status') ||
            q.includes('performance') || q.includes('doing') || q.includes('going') ||
            q.includes('runway') || q.includes('burn') || q.includes('balance') ||
            isAnalytical) {
            toolsToUse.push('getCashFlow');
        }

        if (q.includes('forecast') || q.includes('predict') || q.includes('future') ||
            q.includes('projection') || q.includes('next month') || q.includes('outlook') ||
            q.match(/(\d+)\s*(month|year|day)s?/i)) {
            toolsToUse.push('getForecast');
        }

        if (q.includes('complete') || q.includes('comprehensive') || q.includes('everything') ||
            q.includes('full') || q.includes('detailed') || q.includes('entire') || q.includes('whole') ||
            q.includes('summarize') || q.includes('summarise')) {
            return ['getCashFlow', 'getSalesData', 'getExpensesData', 'getReceivables', 'analyzeRisks'];
        }

        if (toolsToUse.length === 0) {
            toolsToUse.push('getCashFlow');
            toolsToUse.push('analyzeRisks');
        }

        if ((q.includes('recommend') || q.includes('suggest') || q.includes('advice') ||
            q.includes('should') || q.includes('improve')) && !toolsToUse.includes('analyzeRisks')) {
            toolsToUse.push('analyzeRisks');
        }

        return [...new Set(toolsToUse)];
    }

    checkFastPath(query, context) {
        if (!query) return null;
        const q = query.toLowerCase().trim();
        const { metrics } = context;
        if (!metrics) return null;

        const isAnalytical = q.includes('why') || q.includes('reason') || q.includes('explain') ||
            q.includes('breakdown') || q.includes('compare') || q.includes('trend') ||
            q.includes('negative') || q.includes('high') || q.includes('low');
        if (isAnalytical) return null;

        const isMultiPart = (q.match(/\?/g) || []).length > 1 ||
            q.includes(' and ') || q.includes(' also ');
        if (isMultiPart) return null;

        const cleanQ = q.replace(/[?!.,]/g, '').trim();

        if (cleanQ === 'revenue' || cleanQ === 'sales' || cleanQ === 'income' || cleanQ === 'total sales' || cleanQ === 'total revenue' || cleanQ === 'total income' || cleanQ === 'what is my revenue' || cleanQ === 'whats my revenue') {
            return {
                response: `## 📈 Total Revenue\n\nYour total revenue is **₹${(metrics.totalSales || metrics.totalRevenue || metrics.periodRevenue || 0).toLocaleString('en-IN')}** across **${metrics.salesCount || 0}** transactions.`,
                steps: [{ id: 1, type: 'fast', message: 'Instant Retrieval from Cache' }],
                duration: '0.0s', toolsUsed: [], classification: { category: 'Revenue', tone: 'Precise' }, isFastPath: true
            };
        }

        if (cleanQ === 'expenses' || cleanQ === 'cost' || cleanQ === 'total expenses' || cleanQ === 'what are my expenses') {
            return {
                response: `## 📉 Total Expenses\n\nYour total expenses are **₹${(metrics.totalExpenses || metrics.periodExpenses || 0).toLocaleString('en-IN')}** across **${metrics.expensesCount || 0}** transactions.`,
                steps: [{ id: 1, type: 'fast', message: 'Instant Retrieval from Cache' }],
                duration: '0.0s', toolsUsed: [], classification: { category: 'Expenses', tone: 'Precise' }, isFastPath: true
            };
        }

        if (cleanQ === 'net profit' || cleanQ === 'profit' || cleanQ === 'what is my net profit' || cleanQ === 'whats my net profit' || cleanQ === 'how is my profit margin' || cleanQ === 'profit margin') {
            const netProfit = metrics.netProfit || 0;
            const isProfitable = netProfit >= 0;
            return {
                response: `## 💰 Net Profit\n\nYou are **${isProfitable ? 'Profitable ✅' : 'Loss Making ⚠️'}**.\n\n- **Net Profit:** ₹${netProfit.toLocaleString('en-IN')}\n- **Margin:** ${metrics.profitMargin || 0}%`,
                steps: [{ id: 1, type: 'fast', message: 'Instant Retrieval from Cache' }],
                duration: '0.0s', toolsUsed: [], classification: { category: 'Profitability', tone: 'Precise' }, isFastPath: true
            };
        }

        if (cleanQ === 'cash balance' || cleanQ === 'balance' || cleanQ === 'what is my cash balance' || cleanQ === 'whats my cash balance') {
            const bal = metrics.cashBalance || metrics.currentCash || 0;
            return {
                response: `## 💰 Cash Balance\n\nYour current cash balance (all-time sales minus expenses) is **₹${bal.toLocaleString('en-IN')}**.`,
                steps: [{ id: 1, type: 'fast', message: 'Instant Retrieval from Cache' }],
                duration: '0.0s', toolsUsed: [], classification: { category: 'Balance', tone: 'Precise' }, isFastPath: true
            };
        }

        if (cleanQ === 'burn rate' || cleanQ === 'daily burn' || cleanQ === 'what is my burn rate' || cleanQ === 'whats my burn rate') {
            const burn = metrics.burnRate || metrics.dailyBurn30 || metrics.dailyBurn || 0;
            return {
                response: `## 🔥 Daily Burn Rate\n\nYour 30-day average daily burn rate is **₹${Math.round(burn).toLocaleString('en-IN')}/day**.`,
                steps: [{ id: 1, type: 'fast', message: 'Instant Retrieval from Cache' }],
                duration: '0.0s', toolsUsed: [], classification: { category: 'Burn Rate', tone: 'Precise' }, isFastPath: true
            };
        }

        if (cleanQ === 'runway' || cleanQ === 'cash runway' || cleanQ === 'what is my cash runway' || cleanQ === 'whats my cash runway' || cleanQ === 'how many days of runway') {
            const runway = metrics.runwayDays ?? 999;
            const burn = metrics.burnRate || metrics.dailyBurn30 || metrics.dailyBurn || 0;
            return {
                response: `## ⏱️ Cash Runway\n\nYour cash runway is **${runway === 999 ? '999+ days' : `${runway} days`}** at a daily burn rate of **₹${Math.round(burn).toLocaleString('en-IN')}**.`,
                steps: [{ id: 1, type: 'fast', message: 'Instant Retrieval from Cache' }],
                duration: '0.0s', toolsUsed: [], classification: { category: 'Runway', tone: 'Precise' }, isFastPath: true
            };
        }

        return null;
    }

    async run(query, context = {}) {
        this.steps = [];
        this.startTime = Date.now();
        this.context = { ...context, query };

        if (!query) {
            return { response: "Please ask a valid question.", steps: [], duration: "0s", toolsUsed: [] };
        }

        const fastResponse = this.checkFastPath(query, context);
        if (fastResponse) return fastResponse;

        try {
            if (!this.isFinanceRelated(query)) {
                return {
                    response: "## ❌ Outside My Scope\n\nI'm Cashly AI, your dedicated **financial advisor**. I can only help with questions related to:\n\n- Cash flow and financial health\n- Sales, revenue, and income analysis\n- Expense tracking and cost reduction\n- Receivables and payment collection\n- Business risks and recommendations\n- Financial forecasting and planning\n- Inventory and stock management\n\n**Please ask me a finance or business-related question!**",
                    steps: [{ id: 1, type: 'validation', message: 'Query validation failed - Not finance related' }],
                    duration: '0.1s', toolsUsed: []
                };
            }

            this.addStep('planning', 'Analyzing your question...');
            const toolsToRun = await this.planTools(query);
            this.addStep('planning', `Tools selected: ${toolsToRun.join(', ')}`);

            const toolResults = {};
            const dependentTools = new Set(['getCashFlow', 'analyzeRisks']);
            const baseTools = toolsToRun.filter(t => !dependentTools.has(t));
            const postTools = toolsToRun.filter(t => dependentTools.has(t));

            if (baseTools.length > 0) {
                const baseOutputs = await Promise.all(baseTools.map(t => this.executeTool(t, this.context)));
                baseTools.forEach((toolName, i) => {
                    const result = baseOutputs[i];
                    toolResults[toolName] = result;
                    if (result?.result) {
                        if (toolName === 'getSalesData') this.context.salesData = result;
                        if (toolName === 'getExpensesData') this.context.expensesData = result;
                        if (toolName === 'getReceivables') this.context.receivablesData = result;
                    }
                    this.addStep('execution', `✓ ${toolName} complete`);
                });
            }

            if (postTools.length > 0) {
                const postOutputs = await Promise.all(postTools.map(t => this.executeTool(t, this.context)));
                postTools.forEach((toolName, i) => {
                    const result = postOutputs[i];
                    toolResults[toolName] = result;
                    if (result?.result && toolName === 'getCashFlow') {
                        this.context.cashFlowData = result;
                    }
                    this.addStep('execution', `✓ ${toolName} complete`);
                });
            }

            this.addStep('generation', 'Generating analysis...');
            const response = await this.generateResponse(query, toolResults);
            const duration = ((Date.now() - this.startTime) / 1000).toFixed(1);

            return {
                response,
                steps: this.steps,
                duration: `${duration}s`,
                toolsUsed: toolsToRun,
                classification: { category: 'Financial Analysis', tone: 'Professional' },
                chartData: toolResults.getForecast?.result?.forecast || null
            };
        } catch (error) {
            console.error('Agent execution error:', error);
            return {
                response: "I encountered an error while processing your request. Please try again or rephrase your question.",
                steps: this.steps, duration: "0s", toolsUsed: []
            };
        }
    }

    addStep(type, message) {
        this.steps.push({ id: Date.now() + Math.random(), type, message, timestamp: new Date().toISOString() });
    }

    async generateResponse(query, toolResults) {
        const toolContext = Object.entries(toolResults)
            .map(([tool, data]) => {
                const result = data.result || data;
                return `=== ${tool} ===\n${result?.formatted || JSON.stringify(result)}`;
            })
            .join('\n\n');

        const summaryJSON = this.context.systemContext || '';

        if (client) {
            try {
                const systemPrompt = `You are Cashly AI — a precise financial and business assistant for Cashly (Indian MSME financial intelligence platform).

=== NON-NEGOTIABLE RULES ===
1. Answer the user's exact question in the FIRST sentence. No greetings, no preamble, no "I'll help you with...".
2. Cite numbers STRICTLY from SUMMARY_JSON and tool outputs below. Never invent, estimate, or recalculate totals independently.
3. If a number is not in the data, say "Not available in your uploaded data."
4. Never contradict SUMMARY_JSON — if tool data differs, use SUMMARY_JSON for balance/runway/burn figures.
5. No filler phrases like "Great question!", "Of course!", "I'm Cashly".
6. You can also answer questions about Cashly features (Dashboard, Income, Expenses, Due Payers, Reconcile, Upload Data, AI Analysis, PDF/CSV Export, Forecasting).

USER QUESTION: "${query}"

SUMMARY_JSON (canonical metrics — use these for all KPI figures):
${summaryJSON}

TOOL DATA (itemized breakdowns — use for lists, categories, client names):
${toolContext}

=== FORMAT RULES ===
- Use ## Heading matching the question topic
- Bold all ₹ amounts and key metrics
- Use bullet lists with emoji (✅ ⚠️ 💡 📈 📉)
- Keep responses concise and scannable`;

                const completion = await client.chat.completions.create({
                    model: modelName,
                    messages: [
                        { role: "system", content: systemPrompt },
                        { role: "user", content: query }
                    ],
                    max_tokens: 1500,
                    temperature: 0
                }, { timeout: 12000 });

                return completion.choices[0].message.content;
            } catch (error) {
                console.error('LLM API Error/Timeout:', error.status || 'Timeout', error.message);
            }
        }

        return this.generateLocalResponse(query, toolResults);
    }

    generateLocalResponse(query, toolResults) {
        const q = query.toLowerCase();
        const { metrics } = this.context;

        if (q.includes('hello') || q.includes('hi ') || q === 'hi' || q.includes('hey')) {
            if (metrics) {
                const bal = metrics.cashBalance || metrics.currentCash || 0;
                const netProfit = metrics.netProfit || 0;
                return `**Here's your business at a glance:**\n\n- **Cash Balance:** ₹${bal.toLocaleString('en-IN')}\n- **Revenue (period):** ₹${(metrics.totalSales || metrics.periodRevenue || 0).toLocaleString('en-IN')}\n- **Expenses (period):** ₹${(metrics.totalExpenses || metrics.periodExpenses || 0).toLocaleString('en-IN')}\n- **Net Profit:** ₹${netProfit.toLocaleString('en-IN')} ${netProfit >= 0 ? '✅' : '⚠️'}\n- **Daily Burn:** ₹${Math.round(metrics.burnRate || metrics.dailyBurn30 || metrics.dailyBurn || 0).toLocaleString('en-IN')}/day\n\nAsk me anything specific — expenses, revenue trends, risks, or forecasts.`;
            }
            return `Ask me anything about your finances — expenses, revenue, burn rate, risks, or forecasts.`;
        }

        const cashFlow = toolResults.getCashFlow?.result;
        const sales = toolResults.getSalesData?.result;
        const expenses = toolResults.getExpensesData?.result;
        const receivables = toolResults.getReceivables?.result;
        const risks = toolResults.analyzeRisks?.result;
        const forecast = toolResults.getForecast?.result;

        const inventory = toolResults.getInventoryData?.result;

        if (q.includes('who are you') || q.includes('what can you do') || q === 'help') {
            return `## 🤖 Cashly Intelligence\n\nI analyze your uploaded Cashly ledgers and answer questions about:\n\n- **Cash Balance, Revenue, Expenses & Net Profit**\n- **Expense Reduction** (top spending categories & 10% savings targets)\n- **Overdue Receivables** (who owes you and days overdue)\n- **Cash Runway & Daily Burn Rate**\n- **Business Risks & Cash Forecasts**`;
        }

        if (!cashFlow && !sales && !expenses && !receivables && !forecast && !inventory && !metrics) {
            return `## ⚠️ No Financial Data Found\n\nI couldn't find any financial transactions for your business. Please upload data via the **Upload** page first.`;
        }

        if ((q.includes('reduce') || q.includes('cut') || q.includes('save') || q.includes('lower') || q.includes('optimize')) && (q.includes('expense') || q.includes('cost') || q.includes('spend') || q.includes('burn'))) {
            const totalExp = metrics?.totalExpenses ?? expenses?.periodExpenses ?? 0;
            const burn = metrics?.burnRate ?? metrics?.dailyBurn30 ?? expenses?.dailyBurn30 ?? 0;
            const cats = expenses?.topCategories || [];
            if (cats.length > 0) {
                const top = cats[0];
                const save10 = Math.round(top.amount * 0.1);
                const list = cats.slice(0, 4).map(c => `- **${c.category}:** ₹${Math.round(c.amount).toLocaleString('en-IN')}`).join('\n');
                return `## 📉 How to Reduce Expenses\n\nYour largest expense category is **${top.category}** (₹${Math.round(top.amount).toLocaleString('en-IN')}); cutting it by 10% saves **₹${save10.toLocaleString('en-IN')}**.\n\n**Top Expense Categories:**\n${list}\n\n- **Period Expenses:** ₹${Math.round(totalExp).toLocaleString('en-IN')}\n- **Daily Burn (30d avg):** ₹${Math.round(burn).toLocaleString('en-IN')}/day\n\n💡 Audit recurring charges in **${top.category}** first for immediate burn reduction.`;
            }
            return `## 📉 How to Reduce Expenses\n\nYour period expenses are **₹${Math.round(totalExp).toLocaleString('en-IN')}** (daily burn **₹${Math.round(burn).toLocaleString('en-IN')}/day**).\n\n💡 Review your largest categories on the **Expenses** page and target a 10% cut (saving **₹${Math.round(totalExp * 0.1).toLocaleString('en-IN')}**).`;
        }

        if ((q.includes('increase') || q.includes('grow') || q.includes('boost') || q.includes('improve')) && (q.includes('revenue') || q.includes('sales') || q.includes('income'))) {
            const rev = metrics?.totalRevenue ?? metrics?.totalSales ?? sales?.periodRevenue ?? 0;
            const pending = metrics?.pendingTotal ?? receivables?.pendingTotal ?? 0;
            const overdue = metrics?.overdueTotal ?? receivables?.overdueTotal ?? 0;
            return `## 📈 How to Increase Revenue & Cash Inflow\n\nYour period revenue is **₹${Math.round(rev).toLocaleString('en-IN')}**, with **₹${Math.round(pending).toLocaleString('en-IN')}** in pending receivables (**₹${Math.round(overdue).toLocaleString('en-IN')}** overdue).\n\n- 💡 **Immediate Cash:** Collect overdue invoices in **Due Payers** to unlock **₹${Math.round(overdue).toLocaleString('en-IN')}**.\n- 💡 **Channel Focus:** Double down on your top-performing payment channels on the **Income** page.`;
        }

        if (q.includes('runway') || q.includes('burn')) {
            const runway = metrics?.runwayDays ?? cashFlow?.runwayDays ?? 999;
            const burn = metrics?.burnRate ?? metrics?.dailyBurn30 ?? cashFlow?.dailyBurn30 ?? 0;
            const bal = metrics?.cashBalance ?? cashFlow?.cashBalance ?? 0;
            return `## ⏱️ Cash Runway\n\nYour cash runway is **${runway === 999 ? '999+ days' : `${runway} days`}**.\n\n- **Cash Balance:** ₹${Math.round(bal).toLocaleString('en-IN')}\n- **Daily Burn (30d avg):** ₹${Math.round(burn).toLocaleString('en-IN')}\n\n${runway < 30 ? '⚠️ **Action needed:** Less than 30 days of runway remaining.' : '✅ Runway looks stable.'}`;
        }

        if (q.includes('overdue') || q.includes('who owes') || q.includes('receivable') || q.includes('pending') || q.includes('debtor') || q.includes('collect')) {
            const pending = metrics?.pendingTotal ?? receivables?.pendingTotal ?? 0;
            const overdue = metrics?.overdueTotal ?? receivables?.overdueTotal ?? 0;
            const overdueCount = metrics?.overdueCount ?? receivables?.overdueCount ?? 0;
            const list = (receivables?.overdueList || []).slice(0, 5).map(r => `- **${r.name}**: ₹${Math.round(r.amount).toLocaleString('en-IN')} (${r.daysOverdue} days overdue)`).join('\n');
            return `## ⚠️ Receivables & Overdue Invoices\n\nYou have **${overdueCount} overdue invoice(s)** totalling **₹${Math.round(overdue).toLocaleString('en-IN')}** out of **₹${Math.round(pending).toLocaleString('en-IN')}** total pending.\n\n${list || 'No overdue clients found.'}\n\n💡 Follow up with overdue clients in **Due Payers** to boost your cash balance.`;
        }

        if (q.includes('expense') || q.includes('cost') || q.includes('spending')) {
            const totalExp = metrics?.totalExpenses ?? expenses?.periodExpenses ?? 0;
            const burn = metrics?.burnRate ?? metrics?.dailyBurn30 ?? expenses?.dailyBurn30 ?? 0;
            const cats = (expenses?.topCategories || []).map(c => `- **${c.category}**: ₹${Math.round(c.amount).toLocaleString('en-IN')}`).join('\n');
            return `## 📉 Expense Breakdown\n\nYour period expenses total **₹${Math.round(totalExp).toLocaleString('en-IN')}** (daily burn **₹${Math.round(burn).toLocaleString('en-IN')}/day**).\n\n${cats ? `**Top Categories:**\n${cats}` : 'No category breakdown available in your uploaded data.'}`;
        }

        if (q.includes('sales') || q.includes('revenue') || q.includes('income')) {
            const rev = metrics?.totalRevenue ?? metrics?.totalSales ?? sales?.periodRevenue ?? 0;
            const allRev = sales?.allTimeRevenue ?? rev;
            return `## 📈 Revenue Summary\n\nYour period revenue is **₹${Math.round(rev).toLocaleString('en-IN')}** (all-time: **₹${Math.round(allRev).toLocaleString('en-IN')}**).`;
        }

        if (q.includes('inventory') || q.includes('stock')) {
            if (inventory) {
                return `## 📦 Inventory Status\n\nYou have **${inventory.itemCount} items** worth **₹${Math.round(inventory.totalValue).toLocaleString('en-IN')}**.`;
            }
        }

        if (q.includes('profit') || q.includes('why') || q.includes('negative')) {
            const rev = metrics?.totalRevenue ?? metrics?.totalSales ?? cashFlow?.periodRevenue ?? 0;
            const exp = metrics?.totalExpenses ?? cashFlow?.periodExpenses ?? 0;
            const net = metrics?.netProfit ?? cashFlow?.netProfit ?? (rev - exp);
            const margin = metrics?.profitMargin ?? cashFlow?.profitMargin ?? 0;
            const profitable = net >= 0;
            return `## 💰 Profitability Analysis\n\nYour business is **${profitable ? 'Profitable ✅' : 'Loss-Making ⚠️'}** in this period.\n\n- **Revenue:** ₹${Math.round(rev).toLocaleString('en-IN')}\n- **Expenses:** ₹${Math.round(exp).toLocaleString('en-IN')}\n- **Net Profit:** ₹${Math.round(net).toLocaleString('en-IN')} (${margin}% margin)\n\n${!profitable ? `> Expenses exceed revenue by ₹${Math.abs(Math.round(net)).toLocaleString('en-IN')}. Review top expense categories to identify cuts.` : `> Healthy margin. Continue managing costs to protect profitability.`}`;
        }

        if (q.includes('cash flow') || q.includes('cashflow') || q.includes('how is my business')) {
            const bal = metrics?.cashBalance ?? cashFlow?.cashBalance ?? 0;
            const rev = metrics?.totalRevenue ?? metrics?.totalSales ?? cashFlow?.periodRevenue ?? 0;
            const exp = metrics?.totalExpenses ?? cashFlow?.periodExpenses ?? 0;
            const net = metrics?.netProfit ?? cashFlow?.netProfit ?? (rev - exp);
            const margin = metrics?.profitMargin ?? cashFlow?.profitMargin ?? 0;
            const burn = metrics?.burnRate ?? metrics?.dailyBurn30 ?? cashFlow?.dailyBurn30 ?? 0;
            const runway = metrics?.runwayDays ?? cashFlow?.runwayDays ?? 999;
            return `## 💰 Cash Flow\n\n- **Cash Balance:** ₹${Math.round(bal).toLocaleString('en-IN')}\n- **Period Revenue:** ₹${Math.round(rev).toLocaleString('en-IN')}\n- **Period Expenses:** ₹${Math.round(exp).toLocaleString('en-IN')}\n- **Net Profit:** ₹${Math.round(net).toLocaleString('en-IN')} (${margin}%)\n- **Daily Burn:** ₹${Math.round(burn).toLocaleString('en-IN')}\n- **Runway:** ${runway === 999 ? '999+ days' : `${runway} days`}`;
        }

        if (q.includes('risk') || q.includes('problem')) {
            if (risks?.riskCount > 0) {
                return `## ⚠️ Risk Analysis\n\n**${risks.riskCount} risk(s) identified:**\n\n${risks.risks.map(r => `- **${r.title}** (${r.level}): ${r.description}`).join('\n')}`;
            }
            return `## ✅ Risk Assessment\n\nNo significant risks detected.`;
        }

        if (q.includes('forecast') || q.includes('predict') || q.includes('future')) {
            if (forecast) {
                return `## 🔭 Forecast\n\n${forecast.formatted}\n\n- **Projected Status:** ${forecast.status}\n- **Runway:** ${forecast.runwayDays === 999 ? '999+ days' : `${forecast.runwayDays} days`}`;
            }
        }

        return this.generateFullReport(cashFlow, sales, expenses, receivables, risks);
    }

    generateFullReport(cashFlow, sales, expenses, receivables, risks) {
        const m = this.context?.metrics;
        const bal = m?.cashBalance ?? cashFlow?.cashBalance ?? 0;
        const revenue = m?.totalRevenue ?? m?.totalSales ?? cashFlow?.periodRevenue ?? sales?.periodRevenue ?? 0;
        const exp = m?.totalExpenses ?? cashFlow?.periodExpenses ?? expenses?.periodExpenses ?? 0;
        const net = m?.netProfit ?? (cashFlow?.netProfit !== undefined ? cashFlow.netProfit : (revenue - exp));

        let resp = `## 📊 Financial Summary\n\n- **Cash Balance:** ₹${Math.round(bal).toLocaleString('en-IN')}\n- **Revenue:** ₹${Math.round(revenue).toLocaleString('en-IN')}\n- **Expenses:** ₹${Math.round(exp).toLocaleString('en-IN')}\n- **Net Profit:** ₹${Math.round(net).toLocaleString('en-IN')}\n`;

        if (risks?.riskCount > 0) {
            resp += `\n### ⚠️ Risks\n${risks.risks.map(r => `- ${r.title}: ${r.description}`).join('\n')}`;
        }
        return resp;
    }
}

module.exports = CashlyAgent;
