// Localized rich showcase data (Default: English `en`; native Chinese `zh`; localized packs for ja/ko/es/fr)

const PACK_EN = {
  profile: {
    summary: 'Curious learner who prefers intuitive first principles and real-world analogies over dry textbook jargon.',
    fluent: ['Everyday tech basics', 'High-school physics intuition'],
    working: ['Home cooking basics', 'Supply and demand'],
    unfamiliar: ['Food chemistry & heat transfer', 'Game theory & signaling', 'Sociology of consumption'],
  },
  handbooks: [
    {
      id: 'hb-kitchen',
      slug: 'kitchen-first-principles',
      emoji: '🍳',
      title: 'First Principles of Cooking',
      description: 'Stop memorizing recipes step by step. Master heat transfer, moisture control, and flavor chemistry behind stir-frying, searing, and braising.',
      updatedAt: '2026-12-28',
      isDemoSeed: true,
      demoLang: 'en',
      units: [
        {
          id: 'u-veg-water',
          title: 'Moisture Control = Temperature Control: The 100°C Ceiling',
          domain: 'Heat Transfer & Physics',
          section: 'I. Heat Physics / Moisture & Maillard',
          keywords: ['stir-fry', 'greens', 'watery', 'moisture', 'maillard', 'sear', 'steak', 'fish', 'stick', 'crispy', 'pan', 'cook'],
          origins: [
            'Why do my stir-fried greens always turn watery and dull instead of crisp and fragrant?',
            'Why do chefs pat a steak completely dry with paper towels before searing?',
          ],
          body:
            'As long as liquid water sits in your pan, the surface temperature is locked at the boiling point of water: **100°C (212°F)**. At 100°C, food can only be boiled — it can never trigger the **Maillard browning reaction (~140°C–165°C)** that creates deep aroma.\n\n' +
            'Soggy stir-fried greens happen when wet leaves + a lukewarm pan + early salting draw water out of plant cells, turning a quick stir-fry into a slow boil where chlorophyll turns olive-yellow.\n\n' +
            '**Transferable Method**: (1) Dry ingredients before they hit the pan; (2) Preheat well and avoid overcrowding the pan; (3) Add salt near the very end.',
          thought: '',
          updatedAt: '2026-12-28',
        },
        {
          id: 'u-oil-film',
          title: 'Hot Pan, Cold Oil: Sealing Microscopic Metal Pores',
          domain: 'Surface Physics & Non-Stick',
          section: 'I. Heat Physics / Surface & Non-Stick',
          keywords: ['stick', 'pan', 'fish', 'skin', 'iron', 'protein', 'oil', 'egg'],
          origins: ['Why do eggs and meat stick so easily to a stainless-steel or carbon-steel pan?'],
          body:
            'Even a mirror-smooth metal pan is covered in microscopic pits and valleys. When raw protein touches a cold or dry pan, liquid protein seeps into those micro-pores and bonds like glue as it cooks.\n\n' +
            'Heating the dry pan first expands the metal slightly and drives off moisture. Pouring in cool oil right before cooking lets the oil glide across the hot surface and fill those micro-valleys with a thin barrier film — setting surface proteins instantly before they can grip the metal.',
          thought: '',
          updatedAt: '2026-12-27',
        },
      ],
    },
    {
      id: 'hb-society',
      slug: 'social-mental-models',
      emoji: '🔭',
      title: 'Mental Models for Society',
      description: 'Whenever a puzzling social or economic trend appears, unpack the hidden incentives and keep a reusable interdisciplinary lens.',
      updatedAt: '2026-12-29',
      isDemoSeed: true,
      demoLang: 'en',
      units: [
        {
          id: 'u-symbol-consumption',
          title: 'Symbolic Consumption & "The Line Itself Is the Product"',
          domain: 'Sociology · Consumer Psychology',
          section: 'I. Individual Lens / Consumer Psychology',
          keywords: ['viral', 'hype', 'shop', 'line', 'queue', 'close', 'bubble tea', 'coffee', 'franchise', 'repeat', 'status'],
          origins: ['Why do hyped viral shops have massive lines at launch, yet often shut down within a year or two?'],
          body:
            'Beyond functional utility (how good a drink tastes), many products sell **social currency and identity** — what sociologist Jean Baudrillard called **symbolic consumption**.\n\n' +
            'When a shop builds its entire pitch around scarcity, queues, and Instagrammable decor, first-time customers are actually buying *"I was here and caught the trend."* Once the photo is posted, **repeat-purchase motivation collapses to zero** — while prime-location rent and marketing bills keep draining cash.',
          thought: '',
          updatedAt: '2026-12-29',
        },
        {
          id: 'u-signaling',
          title: 'Signaling & Positional Arms Races',
          domain: 'Economics · Game Theory',
          section: 'II. Collective Lens / Signaling & Games',
          keywords: ['degree', 'credential', 'diploma', 'school', 'exam', 'rat race', 'signaling', 'status', 'competition'],
          origins: ['Why do people keep chasing tougher credentials even when most of the coursework is rarely used on the job?'],
          body:
            'When employers cannot easily observe grit or learning speed in a 30-minute interview, costly credentials act as a **screening filter** — known in economics as **Signaling Theory**.\n\n' +
            'More importantly, top credentials are **positional goods**: their value depends on standing ahead of others rather than absolute skill. Like standing on tiptoe in a crowded theater, everyone works harder yet nobody sees any better — and nobody dares sit down first.',
          thought: '',
          updatedAt: '2026-12-29',
        },
      ],
    },
  ],
  sampleQuestions: [
    {
      label: 'Will AI liberate workers — or squeeze the middle class?',
      question: 'As AI automates white-collar work, will it liberate ordinary workers or concentrate gains at the top and squeeze the middle class?',
      category: 'trending',
    },
    {
      label: 'Why do we still work 40+ hours when productivity tripled?',
      question: 'If technology multiplied productivity since 1950, why are most people still locked into 40+ hour workweeks?',
      category: 'society',
    },
    {
      label: 'Should smartphones be banned for teens under 16?',
      question: 'Should governments ban smartphones and social media for teens under 16, or is that ignoring the real structural causes of youth anxiety?',
      category: 'trending',
    },
    {
      label: 'Are college degrees still worth the debt, or mostly signaling?',
      question: 'Why are people chasing ever higher degrees and competitive exams even though everyone feels exhausted?',
      category: 'society',
    },
    {
      label: 'Why do city rents keep rising even when birth rates fall?',
      question: 'Why do prime city housing prices stay stubbornly expensive even in countries with declining populations?',
      category: 'trending',
    },
    {
      label: 'Does free trade lift everyone — or hollow out local towns?',
      question: 'Why do tariffs and free trade spark such fierce conflict — who actually wins and who quietly pays the price?',
      category: 'trending',
    },
    {
      label: 'Why are algorithms making society feel more polarized?',
      question: 'Why does the internet connect everyone yet leave societies feeling more polarized and trapped in echo chambers?',
      category: 'society',
    },
    {
      label: 'Why do EV makers fight brutal money-losing price wars?',
      question: 'Why do electric vehicle makers keep slashing prices even while margins collapse — what industrial economics explains this?',
      category: 'trending',
    },
    {
      label: 'Why does fish skin stick to the pan?',
      question: 'Why does fish skin always tear and stick when pan-frying, and how do I get a crisp intact crust?',
      category: 'everyday',
    },
  ],
  explorations: {
    fish: {
      match: ['fish', 'skin', 'stick', 'pan-fry', 'fry', 'sear'],
      question: 'Why does fish skin always tear and stick when pan-frying, and how do I get a crisp intact crust?',
      suggestedHandbookId: 'hb-kitchen',
      suggestedHandbookTitle: 'First Principles of Cooking',
      directAnswer:
        'Fish skin tears for three simple reasons: **moisture left on the skin, an underheated pan, and flipping too early before proteins release**. Pat the fish bone-dry, preheat the pan before adding oil, lay it skin-side down on medium heat, and wait ~2 minutes until it glides freely when you nudge the pan.',
      relatedUnitId: 'u-veg-water',
      relatedHandbookId: 'hb-kitchen',
      relatedReason: 'This shares the exact same physics as your notes on "Moisture Control = Temperature Control" and "Hot Pan, Cold Oil" in First Principles of Cooking.',
      lenses: [
        {
          id: 'lens-fish-water',
          domain: 'Physics · Moisture & Oil Barrier',
          title: 'Why drying the skin beats pouring extra oil tenfold',
          teaser: 'Water droplets flash-boil on contact and blow holes right through your oil barrier.',
          body:
            'Any water left on fish skin flashes into steam on impact — expanding over a thousand times in volume — which blasts away the protective oil film underneath. Exposed collagen then welds straight onto bare hot metal.\n\n' +
            'That is why **adding more oil cannot rescue wet fish**; it only causes splatter. Patting the skin thoroughly dry (or dusting with a whisper of starch) protects both the oil barrier and the 140°C+ Maillard zone.',
          takeaway: 'Universal rule: for crisp, non-stick searing (fish, tofu, steak, dumplings), remove surface moisture before reaching for extra oil.',
          followUps: [
            'Does dusting a thin layer of cornstarch change the physics differently from paper towels?',
            'If I use a non-stick Teflon pan, does drying the fish skin still matter?',
            'Why does moisture help in braising or poaching instead of hurting?',
          ],
        },
        {
          id: 'lens-fish-protein',
          domain: 'Food Chemistry · Protein Release',
          title: 'Why waiting patiently makes stuck skin let go by itself',
          teaser: 'Proteins grip hardest mid-cook, then shrink and self-release once browned.',
          body:
            'Fish skin is rich in collagen. During the first 30–60 seconds on heat, proteins partially denature into a tacky stage — prying with a spatula right now guarantees a torn skin.\n\n' +
            'Hold steady at medium heat for another minute or two: surface moisture evaporates, proteins finish setting and browning, and the crust contracts slightly — **releasing cleanly from the metal on its own**. A gentle pan shake tells you it is ready to flip.',
          takeaway: 'Do not guess flip time by the clock — use the physical feedback of whether the food slides freely.',
          followUps: [
            'Why does turning the heat too high burn the skin before it self-releases?',
            'Does the same self-release rule apply to chicken breast and pork chops?',
          ],
        },
        {
          id: 'lens-fish-method',
          domain: 'Transferable Method · 4-Step Rule',
          title: 'The "Dry · Hot · Steady · Wait" framework for any delicate food',
          teaser: 'Turn one fish tip into a universal method for tofu, chicken skin, and potstickers.',
          body:
            'Distill the physics above into four cues — **Dry, Hot, Steady, Wait**:\n\n' +
            '1. **Dry**: blot surface water thoroughly;\n' +
            '2. **Hot**: preheat the dry pan before swirling in oil;\n' +
            '3. **Steady**: lower to medium heat once food hits the pan so the crust browns evenly;\n' +
            '4. **Wait**: let the crust release naturally before flipping.',
          takeaway: 'Master these four cues and pan-fried fish, crispy tofu, and seared chicken become one single skill.',
          followUps: [
            'How do I adapt "Dry · Hot · Steady · Wait" for delicate silken tofu?',
            'Why does crowding the pan break this 4-step method immediately?',
          ],
        },
      ],
    },
    involution: {
      match: ['degree', 'credential', 'exam', 'exhausted', 'rat race', 'inflation', 'college'],
      question: 'Why are people chasing ever higher degrees and competitive exams even though everyone feels exhausted?',
      suggestedHandbookId: 'hb-society',
      suggestedHandbookTitle: 'Mental Models for Society',
      directAnswer:
        'It is not because people suddenly love suffering. When top opportunities grow slower than the applicant pool, competition shifts from **growing the pie** to **securing relative rank**. Each individual rationally upgrades their credentials to avoid falling behind, locking everyone into a high-cost arms race.',
      relatedUnitId: 'u-signaling',
      relatedHandbookId: 'hb-society',
      relatedReason: 'Directly linked to your note on "Signaling & Positional Arms Races" — credential inflation is positional competition in action.',
      lenses: [
        {
          id: 'lens-inv-game',
          domain: 'Game Theory Lens',
          title: 'The Prisoner’s Dilemma & Standing on Tiptoe in a Theater',
          teaser: 'Why everyone sees the waste yet nobody dares step off the treadmill first.',
          body:
            'Picture a crowded theater where the front row stands up for a better view. The row behind must stand too, until the entire audience is standing — **nobody sees any better, yet everyone’s legs ache**.\n\n' +
            'In game theory this is an inefficient **Nash Equilibrium**: as long as peers add another degree or internship, stepping back unilaterally hurts your odds. Rational self-defense by each person produces collective burnout.',
          takeaway: 'When stuck in a positional arms race, ask: can I move to a game with different rules instead of standing higher on tiptoe?',
          followUps: [
            'What real industries escaped a positional arms race by changing the rules?',
            'If everyone agrees to sit down, why does someone always get tempted to stand back up?',
            'As an ordinary person without special connections, how do you actually find a non-positional track?',
          ],
        },
        {
          id: 'lens-inv-risk',
          domain: 'Behavioral Economics · Risk Pricing',
          title: 'Why safe civil-service exams boom during uncertain times',
          teaser: 'When volatility rises, certainty turns into a scarce asset with a soaring price.',
          body:
            'Behavioral economics shows people feel the pain of loss roughly **twice as intensely** as an equivalent gain (**loss aversion**). During fast booms, upside feels abundant and people accept risk.\n\n' +
            'When industry volatility rises, a predictable, low-variance job functions like a **long-term insurance policy**. Applicants surge not because the work is effortless, but because certainty has become scarce — and its price in exam effort rises accordingly.',
          takeaway: 'View career choices as a return-plus-volatility portfolio to see why "dream jobs" rotate across economic cycles.',
          followUps: [
            'Why did young people in the 1990s/2010s prefer startups over stable government jobs?',
            'What hidden long-term risks exist inside seemingly "risk-free" careers?',
          ],
        },
        {
          id: 'lens-inv-signal',
          domain: 'Economics · Screening Costs',
          title: 'Credential Inflation: Why hiring filters keep raising the bar',
          teaser: 'Once everyone clears the old hurdle, employers raise it just to sort applicants.',
          body:
            'When 100 candidates apply for 5 roles, deep evaluation is expensive. Employers fall back on blunt filters like school rank or graduate degrees.\n\n' +
            'Once more applicants cross the old threshold, its sorting power vanishes — so the bar creeps higher. **The job rarely got harder; the screening cost drove signal inflation.**',
          takeaway: 'To escape pure credential inflation, offer hard-to-fake direct proof: public projects, writing, or real problems solved.',
          followUps: [
            'Will AI make resumes and credentials even less trustworthy as signals?',
            'What kinds of "direct proof" are hardest to fake in non-tech fields?',
          ],
        },
      ],
    },
    milktea: {
      match: ['bubble tea', 'coffee', 'franchise', 'lose money', 'shops', 'opening'],
      question: 'Why do bubble tea and coffee franchises keep opening everywhere even when most franchisees reportedly lose money?',
      suggestedHandbookId: 'hb-society',
      suggestedHandbookTitle: 'Mental Models for Society',
      directAnswer:
        'Because **franchisors, landlords, and franchisees get paid by totally different metrics**. Franchisees rely on thin margins per cup after rent and labor, whereas many aggressive chains profit upfront from **franchise fees, equipment markups, and supply-chain margins** — so expansion stays profitable for headquarters even when individual stores struggle.',
      relatedUnitId: 'u-symbol-consumption',
      relatedHandbookId: 'hb-society',
      relatedReason: 'Pairs cleanly with your note on "Symbolic Consumption" — this adds the upstream business-incentive half of the puzzle.',
      lenses: [
        {
          id: 'lens-tea-incentive',
          domain: 'Business Economics · Incentive Misalignment',
          title: 'Selling Shovels vs. Digging for Gold',
          teaser: 'When headquarters profits per store opened rather than per store profitable, oversupply is built in.',
          body:
            'During the California Gold Rush, reliable fortunes went to shovel sellers rather than prospectors. In many beverage franchise networks, headquarters earns upfront fees, store fit-out fees, and locked-in ingredient margins.\n\n' +
            'This **principal-agent misalignment** encourages rapid store density — even cannibalizing nearby locations — because the franchisor collects steady toll revenue while store-level downside sits with the franchisee.',
          takeaway: 'To understand any business puzzle, ask first: what exact metric pays each player in the chain?',
          followUps: [
            'How do great franchise brands align headquarters profit with store profitability?',
            'Where else in daily life do we see "shovel sellers" profiting while participants lose?',
          ],
        },
        {
          id: 'lens-tea-survivor',
          domain: 'Statistics · Survivorship Bias',
          title: 'Why every street looks busy even when most stores quietly fail',
          teaser: 'Closed shops vanish behind new signs; your eyes only count the top 10% survivors.',
          body:
            'Casual observers judge profitability by watching the busiest mall kiosk and multiplying cups by price — textbook **survivorship bias**.\n\n' +
            'Failed shops do not hang a sign reading "Lost $60,000"; they vanish and a fresh logo replaces them next month. Observers also underestimate fixed-cost drag: rent, waste, platform fees, and staff mean selling 150 cups a day just to break even.',
          takeaway: 'Never judge a business by peak-hour revenue alone; check off-peak break-even volume and the hidden denominator of exits.',
          followUps: [
            'How can an ordinary person quickly estimate a shop’s real break-even point?',
            'How does survivorship bias also distort investing and career advice online?',
          ],
        },
        {
          id: 'lens-tea-barrier',
          domain: 'Strategy · Competitive Moats',
          title: 'The Low-Barrier Trap: Why easy entry destroys profits',
          teaser: 'Easy recipes and zero customer switching costs compress margins toward zero.',
          body:
            'A cold rule of competitive markets: **industries with low entry barriers, easily copied products, and near-zero switching costs see average profits drift toward zero.**\n\n' +
            'A hit seasonal drink is copied down the block within two weeks. Without scale supply-chain moats, small shops are dragged straight into discount wars.',
          takeaway: 'Low barriers feel welcoming when you enter — and brutal once you try to keep profits.',
          followUps: [
            'How did Mixue or Luckin still build huge profits inside a low-barrier drink market?',
            'What makes a real moat for a small independent local business?',
          ],
        },
      ],
    },
  },
  gapChecks: {
    'hb-kitchen': {
      summary: 'You have connected two core physical pillars of cooking ("Moisture = Temperature" and "Microscopic Oil Barriers"). Adding these 2 puzzles will unlock 80% of everyday cooking:',
      missing: [
        {
          title: 'Flavor Synergy: Why Salt, Acid, Sugar & Umami Amplify Each Other',
          reason: 'You have mastered heat and texture; next is understanding why a pinch of sugar or splash of acid transforms flat dishes.',
          question: 'Why does adding a tiny pinch of sugar or vinegar make savory dishes taste richer instead of sweet or sour?',
        },
        {
          title: 'Knife Geometry & Heat Penetration Speed',
          reason: 'Unevenly cooked stir-fries usually come from mismatched thickness rather than bad heat control.',
          question: 'Why do chefs insist on uniform cutting sizes — what is the heat-transfer physics behind knife cuts?',
        },
      ],
    },
    'hb-society': {
      summary: 'You already have two sharp lenses for decoding society (Symbolic Consumption + Positional Signaling). These 2 missing puzzles connect individual behavior to market structures:',
      missing: [
        {
          title: 'Principal-Agent Misalignment & Incentive Design',
          reason: 'Explains why seemingly irrational outcomes (over-franchising, performative overtime) persist when decision-makers do not bear the downside.',
          question: 'Why do bubble tea and coffee franchises keep opening everywhere even when most franchisees reportedly lose money?',
        },
        {
          title: 'Survivorship Bias & Base-Rate Intuition',
          reason: 'A vital shield against social-media distortion where extreme outliers look like the everyday norm.',
          question: 'Why does social media make it feel like everyone is getting rich effortlessly, and what statistical biases drive that?',
        },
      ],
    },
  },
};

const PACK_ZH = {
  profile: {
    summary: '好奇心强，喜欢从生活具体问题出发，用通俗直觉看懂背后的底层原理与跨学科理论。',
    fluent: ['日常办公常识', '基础中学物理直觉'],
    working: ['家常做菜经验', '供需基本概念'],
    unfamiliar: ['食品热传导化学细节', '博弈论与信号传递', '社会学符号消费'],
  },
  handbooks: [
    {
      id: 'hb-kitchen',
      slug: 'kitchen-principles',
      emoji: '🍳',
      title: '厨房底层原理',
      description: '不再死记菜谱步骤，从热传导、控水与风味化学看懂「炒、煎、炖」的通用方法。',
      updatedAt: '2026-12-28',
      isDemoSeed: true,
      demoLang: 'zh',
      units: [
        {
          id: 'u-veg-water',
          title: '控水即控温：水分是 100°C 的温度天花板',
          domain: '热传导与物理',
          section: '一、物理基础 / 控温与美拉德',
          keywords: ['炒菜', '青菜', '出水', '控水', '美拉德', '焦香', '锅气', '牛排', '煎鱼', '破皮', '水分', '油温'],
          origins: [
            '为什么我炒青菜总是出水发黄、吃起来像水煮的？',
            '为什么煎牛排前大厨都要拿厨房纸反复擦干表面？',
          ],
          body:
            '锅里只要还有一层明水，整个锅面的温度就会被死死锁在水的沸点 **100°C**。而在 100°C 下，食物只能被「煮熟」，永远无法触发让菜变香的 **美拉德反应（约 140°C–165°C）**。\n\n' +
            '青菜炒出水发黄，通常是因为洗完没沥干 + 锅温不够 + 提前放盐把细胞液杀出来，于是锅里迅速积水，把「快炒」变成了「慢煮」，叶绿素在酸性汁水里受热过久就会发黄。\n\n' +
            '**通用方法**：① 下锅前尽量沥干/擦干表面水；② 锅要足够热、少放一锅的量（别一次塞太满导致锅温骤降）；③ 盐尽量在出锅前放。',
          thought: '',
          updatedAt: '2026-12-28',
        },
        {
          id: 'u-oil-film',
          title: '热锅冷油：在微观凹凸上铺一层隔热缓冲膜',
          domain: '界面与不粘原理',
          section: '一、物理基础 / 界面与不粘',
          keywords: ['粘锅', '热锅冷油', '煎鱼', '破皮', '铁锅', '蛋白质', '不粘'],
          origins: ['铁锅炒肉丝和煎鸡蛋为什么特别容易粘锅？'],
          body:
            '肉眼看起来光滑的铁锅，放大到微观其实布满了极小的凹坑。冷锅下食材时，蛋白质会渗进金属微孔里，受热变性后像胶水一样咬死锅面。\n\n' +
            '先把空锅烧热，金属受热膨胀且表面干燥，再倒入凉油摇匀，油分子的流动性极佳，能迅速铺平微孔形成一层连续油膜；此时下食材，表面蛋白质瞬间凝固定型，就不会和铁锅直接咬合。',
          thought: '',
          updatedAt: '2026-12-27',
        },
      ],
    },
    {
      id: 'hb-society',
      slug: 'social-mental-models',
      emoji: '🔭',
      title: '看懂社会的思维模型',
      description: '每遇到一个让人困惑的社会现象，借事明理，沉淀一把可反复使用的跨学科理论透镜。',
      updatedAt: '2026-12-29',
      isDemoSeed: true,
      demoLang: 'zh',
      units: [
        {
          id: 'u-symbol-consumption',
          title: '符号消费与「排队本身就是产品」',
          domain: '社会学 · 消费心理',
          section: '一、个体视角 / 消费与心理',
          keywords: ['网红店', '排队', '倒闭', '奶茶', '溢价', '打卡', '符号消费', '复购', '社交货币'],
          origins: ['为什么很多网红店开业排长队，却往往一两年就倒闭？'],
          body:
            '在日常消费之外，很多商品卖的并不是使用价值（好不好喝），而是**社交货币与身份标签**——社会学家鲍德里亚称之为**符号消费**。\n\n' +
            '当一家店把「排长队、限量联名、出片装修」做成核心卖点时，消费者第一次买单，买的其实是「我来过、我赶上了潮流」的打卡体验。一旦打卡完成、社交新鲜感退去，**复购动机瞬间归零**；而高昂的商圈房租和营销费还在持续流血，导致「越网红，生命周期越短」。',
          thought: '',
          updatedAt: '2026-12-29',
        },
        {
          id: 'u-signaling',
          title: '信号传递与位置消费的「军备竞赛」',
          domain: '经济学 · 博弈论',
          section: '二、群体结构 / 博弈与信号',
          keywords: ['学区房', '名校', '学历', '考公', '内卷', '信号传递', '筛选', '博弈', '位置消费'],
          origins: ['为什么明知道很多知识工作里用不上，大家还是拼命卷名校和学区房？'],
          body:
            '在信息不对称的市场上（比如雇主很难在 30 分钟面试里看清一个人的学习能力与抗压性），高成本门槛就充当了**筛选信号**——经济学称之为**信号传递理论（Signaling）**。\n\n' +
            '即便学历或证书本身不直接提升某项具体技能，只要「拿到它足够难」，它就能把不同特质的人区分开。更关键的是，这类资源属于**位置商品（Positional Goods）**：它的价值取决于你排在别人前面，而不是绝对水平。因此当大家一起踮起脚尖时，每个人都更累了，但谁也不敢先蹲下。',
          thought: '',
          updatedAt: '2026-12-29',
        },
      ],
    },
  ],
  sampleQuestions: [
    {
      label: 'AI 普及后，普通人是更自由了，还是更容易被平台榨干？',
      question: 'AI 越来越强，普通打工人到底是会被解放出来，还是在平台和资本手里变得更廉价、更易被替代？',
      category: 'trending',
    },
    {
      label: '取消调休、强制双休呼声这么高，为什么迟迟落不了地？',
      question: '取消调休、严格落实八小时工作制和双休，为什么全网呼声极高却一直难以彻底落地？背后的经济与博弈机制是什么？',
      category: 'society',
    },
    {
      label: '高彩礼到底是落后陋习，还是婚姻市场里的风险保证金？',
      question: '高彩礼现象屡禁不止，它究竟只是传统陋习，还是在缺乏制度保障下演化出的婚姻风险定价机制？',
      category: 'society',
    },
    {
      label: '学历贬值后，普通家庭还值不值得砸钱“鸡娃”？',
      question: '为什么现在大家越来越卷学历、卷考公，明明每个人都很累却停不下来？',
      category: 'society',
    },
    {
      label: '延迟退休与社保缴费：年轻人现在交钱到底划不划算？',
      question: '在人口老龄化和延迟退休背景下，年轻人持续缴纳社保到底是一笔划算的保底投资，还是代际转移的隐性税？',
      category: 'trending',
    },
    {
      label: '预制菜进餐厅，消费者到底是在反感什么？',
      question: '预制菜明明更标准化、更省成本，为什么消费者如此反感？背后涉及知情权、价格错配还是饮食信任危机？',
      category: 'trending',
    },
    {
      label: '算法越来越懂你，为什么舆论反而越来越撕裂？',
      question: '为什么推荐算法越来越精准，大家却普遍觉得信息茧房更厚、群体对立越来越极端？',
      category: 'trending',
    },
    {
      label: '为什么奶茶店明知多数加盟商亏钱，还是越开越多？',
      question: '为什么街上奶茶店和咖啡店越开越多，但听说大多数加盟店其实都在亏钱？',
      category: 'society',
    },
    {
      label: '煎鱼为什么老破皮？（厨房里的物理原理）',
      question: '煎鱼为什么老破皮？怎么才能煎出完整焦香的鱼皮？',
      category: 'everyday',
    },
  ],
  explorations: {
    fish: {
      match: ['煎鱼', '破皮', '鱼皮', '炒菜', '粘锅'],
      question: '煎鱼为什么老破皮？怎么才能煎出完整焦香的鱼皮？',
      suggestedHandbookId: 'hb-kitchen',
      suggestedHandbookTitle: '厨房底层原理',
      directAnswer:
        '煎鱼破皮最常见就三个原因：**鱼皮表面没擦干、锅和油没烧到位、鱼皮还没定型就急着翻面**。只要做到「厨房纸彻底擦干鱼身 → 铁锅烧热润油 → 中小火下锅后忍住 2 分钟别动，等能轻松晃动锅子再翻面」，普通铁锅也能煎出完整金黄的鱼皮。',
      relatedUnitId: 'u-veg-water',
      relatedHandbookId: 'hb-kitchen',
      relatedReason: '这和你之前在《厨房底层原理》里沉淀的「控水即控温」与「热锅冷油」其实出自同一套底层物理机制。',
      lenses: [
        {
          id: 'lens-fish-water',
          domain: '物理 · 控水与油膜',
          title: '为什么“擦干鱼皮”比“多倒油”管用十倍？',
          teaser: '哪怕半锅油，鱼皮带水也会在接触瞬间爆油并冲散隔热油膜。',
          body:
            '鱼皮表面如果残留水珠，下锅瞬间水会剧烈汽化（体积瞬间膨胀上千倍），把原本铺平在锅底的保护油膜炸开一个缺口；鱼皮上的胶原蛋白立刻直接贴上滚烫金属并发生粘连。\n\n' +
            '这就是为什么**“多放油”救不了没擦干的鱼**，反而油星四溅。用厨房纸把鱼身内外彻底吸干，再薄拍一层干淀粉吸走残余微水，等于同时守住了「温度高于 140°C」和「油膜不断裂」两条底线。',
          takeaway: '通用法则：凡是追求“不粘 + 焦脆”的煎制（鱼、豆腐、牛排、饺子），第一步永远是除水，而不是狂倒油。',
          followUps: [
            '拍一层薄淀粉和用厨房纸擦干，物理原理上有什么区别？',
            '如果用不粘锅煎鱼，还需要先擦干鱼皮吗？',
            '为什么炖鱼或水煮鱼就不怕水分多？',
          ],
        },
        {
          id: 'lens-fish-protein',
          domain: '食品化学 · 蛋白质定型',
          title: '为什么“忍住别翻面”鱼皮反而自己松开？',
          teaser: '蛋白质刚受热时最粘，彻底焦化收缩后会自动与锅面脱离。',
          body:
            '鱼皮富含胶原蛋白。刚接触热锅的前 30–60 秒，蛋白质处于**半变性发粘阶段**，此时它像热熔胶一样抓着锅底——你用铲子硬铲，只会把完整鱼皮撕成两半。\n\n' +
            '如果保持稳定中火多等 1–2 分钟，表层水分蒸干、蛋白质彻底变性并发生美拉德焦化，鱼皮会轻微收缩变硬，**自己主动从锅底“松口”**。你只需轻轻晃动锅柄，整条鱼能像滑冰一样滑动，那才是翻面的信号。',
          takeaway: '判断翻面时机不靠猜秒数，而靠「轻晃锅子能自由滑动」这个物理反馈。',
          followUps: [
            '火太大为什么反而会粘焦、等不到自动脱锅？',
            '煎鸡胸肉、猪排时也符合“先粘后松”这个规律吗？',
          ],
        },
        {
          id: 'lens-fish-method',
          domain: '实操通法 · 通用四步法',
          title: '一套迁移到煎豆腐、煎鸡排的「干热稳等」四步法',
          teaser: '把单次煎鱼升维成所有易碎食材的通用流程。',
          body:
            '把上面的原理浓缩成 4 个字——**干、热、稳、等**：\n\n' +
            '1. **干**：吸干表面水（鱼皮/豆腐/鸡腿肉同理）；\n' +
            '2. **热**：锅体充分预热后再铺油，让油膜均匀覆盖金属微孔；\n' +
            '3. **稳**：下锅后转为中小火，避免外焦里生；\n' +
            '4. **等**：不急着铲，等表层焦化结壳自动脱锅再翻面。',
          takeaway: '学会这一套通法，煎鱼、煎老豆腐、煎锅贴就不再是三道不同的菜，而是同一个动作。',
          followUps: [
            '嫩豆腐比老豆腐更容易碎，怎么微调“干热稳等”四步法？',
            '为什么一锅里塞太多食材，会瞬间破坏这套原理？',
          ],
        },
      ],
    },
    involution: {
      match: ['学历', '考公', '内卷', '很累', '停不下来', '名校'],
      question: '为什么现在大家越来越卷学历、卷考公，明明每个人都很累却停不下来？',
      suggestedHandbookId: 'hb-society',
      suggestedHandbookTitle: '看懂社会的思维模型',
      directAnswer:
        '核心原因不是大家突然更爱吃苦，而是**好岗位与确定性的供给增速放缓后，竞争从「把蛋糕做大」变成了「抢排位顺序」**。在这种结构下，学历和编制的价值取决于“我比别人高一截”，单个人的理性自保叠加起来，就造成了所有人一起精疲力竭的局面。',
      relatedUnitId: 'u-signaling',
      relatedHandbookId: 'hb-society',
      relatedReason: '这和你之前沉淀的「信号传递与位置消费」完全同源——考公热与学历通胀正是位置博弈在就业市场的延伸案例。',
      lenses: [
        {
          id: 'lens-inv-game',
          domain: '博弈论透镜',
          title: '囚徒困境与「电影院踮脚效应」',
          teaser: '为什么每个人都知道一起卷没意义，却没人敢先停下？',
          body:
            '想象一个满座的电影院，第一排的人站起来看，第二排为了不被挡住也只能站起来，最后全场人都站着看完了整场电影——**视野没有任何改善，但所有人都累断了腿**。\n\n' +
            '在博弈论里，这叫**纳什均衡下的集体低效**：只要别人还在刷简历、读研、报班，你单方面“躺平”就会立刻掉队。因此「继续加码」成了每个个体唯一理性的防卫动作，于是整个系统锁死在了高消耗均衡里。',
          takeaway: '看清结构之后，关键不是责怪自己不够努力，而是问：有没有“不用站在同一个影院里踮脚”的错位赛道？',
          followUps: [
            '现实里有哪些行业或个体成功跳出了“踮脚内卷”？',
            '普通人没资源，具体怎么寻找“换个影院”的错位赛道？',
            '就算大家约定一起坐下，为什么总有人忍不住先偷偷站起来？',
          ],
        },
        {
          id: 'lens-inv-risk',
          domain: '行为经济学 · 风险偏好',
          title: '为什么“考公热”本质是一场对不确定性的保险购买？',
          teaser: '当高风险高回报的叙事褪色，人们对「确定性」的溢价会飙升。',
          body:
            '行为经济学发现，人对**损失的痛苦**大约是同等**获得快乐的 2 倍**（损失厌恶）。在经济高速增长期，市场机会多、容错率高，大家愿意冒风险去搏高薪；\n\n' +
            '但当行业波动加大、35 岁焦虑弥漫时，一份「波动极低、预期稳定」的编制工作，本质上相当于一张**抵抗未来不确定性的长期保单**。人们涌向考公，不是因为工作本身多轻松，而是因为市场里「确定性」变得极其稀缺，价格自然被哄抬到极高。',
          takeaway: '把职业选择看成“收益 + 波动率”的资产组合，就能瞬间理解不同年代的热门职业为什么会风水轮流转。',
          followUps: [
            '为什么 90 年代“下海经商”和 2015 年进互联网时，大家反而不在意编制？',
            '看似“零波动”的铁饭碗，长期来看藏着什么隐性风险？',
          ],
        },
        {
          id: 'lens-inv-signal',
          domain: '经济学 · 筛选与通胀',
          title: '学历通胀：当信号成本越来越高，筛选器如何失灵？',
          teaser: '人人都有本科和硕士时，用人单位只能不断抬高门槛。',
          body:
            '如果 100 个人竞争 5 个岗位，招聘方为了省去逐一深度考察的高昂成本，最省事的做法就是用学历、学校、证书画一条硬杠。\n\n' +
            '当越来越多人通过读研跨过原来的杠，这条杠就失去了区分度——于是杠被抬高到“双一流硕士 + 多段大厂实习”。**并不是岗位真的突然需要更高深的知识，而是“筛选成本”迫使信号不断通胀**。',
          takeaway: '跳出信号通胀的方法，往往是提供比文凭更难伪造的「直接证据」（如可公开检验的作品、项目、真实解决过的问题）。',
          followUps: [
            'AI 普及之后，文凭和简历作为筛选信号会更失效吗？',
            '非技术岗位（比如文科、商科）怎么打造难伪造的“直接证据”？',
          ],
        },
      ],
    },
    milktea: {
      match: ['奶茶', '咖啡', '加盟', '亏钱', '越开越多', '商业'],
      question: '为什么街上奶茶店和咖啡店越开越多，但听说大多数加盟店其实都在亏钱？',
      suggestedHandbookId: 'hb-society',
      suggestedHandbookTitle: '看懂社会的思维模型',
      directAnswer:
        '因为在这个行业里，**品牌方、房东和加盟商的赚钱逻辑完全不同**。加盟商赚的是“卖出一杯杯奶茶扣除房租人工后的微薄利润”，而不少快招品牌赚的是“加盟费、装修费和原料差价”——只要不断有新创业者进场接棒，街上店面就会越开越多，哪怕单店存活率很低。',
      relatedUnitId: 'u-symbol-consumption',
      relatedHandbookId: 'hb-society',
      relatedReason: '和你之前记的「网红店符号消费与复购陷阱」高度相关，这次从供应链和商业激励结构切入，刚好补全另一半拼图。',
      lenses: [
        {
          id: 'lens-tea-incentive',
          domain: '商业经济学 · 激励错位',
          title: '卖水的人 vs 淘金的人：谁在真正收过路费？',
          teaser: '当上游按“开店数量”而不是“单店盈利”赚钱，生态就会畸形扩张。',
          body:
            '历史上加州淘金热里，最稳赚不赔的往往不是淘金客，而是卖牛仔裤和铁锹的人。在许多饮品加盟体系里，品牌总部的核心收入来自**前端加盟费 + 设备绑定 + 持续供应原料**。\n\n' +
            '只要新店能开起来并撑过半年，总部和商业地产房东就已经收回了大部分利润。这种**委托-代理激励错位**导致总部天然倾向于鼓励加密开店，甚至同一条街开三家互相分流，而把单店盈亏风险全部留给了加盟商。',
          takeaway: '分析任何商业现象，第一问永远是：链条上的每一环，到底靠什么指标赚钱？',
          followUps: [
            '真正优秀的连锁品牌是怎么把总部利益和加盟商盈利绑在一起的？',
            '生活里还有哪些“卖水人稳赚、淘金人亏钱”的典型行业？',
          ],
        },
        {
          id: 'lens-tea-survivor',
          domain: '统计学 · 幸存者偏差',
          title: '为什么你走在街上总觉得“生意很好”，看不到亏钱的人？',
          teaser: '倒闭的店已经换了招牌，你眼里只剩下排队的头部 10%。',
          body:
            '普通人评估开奶茶店赚不赚钱，往往靠肉眼观察商场里那几家排队的头部门店，心里默默一算“一天卖 500 杯肯定暴利”。\n\n' +
            '这就是典型的**幸存者偏差 + 可得性偏误**：关门止损的店早就撤场换了下一家新招牌，不会在街上挂个牌子写“我亏了 40 万”。同时人们极易忽略固定成本的吞噬力——房租、损耗、平台抽佣、人工和设备折旧，每天一睁眼就要先卖掉 150 杯才能回本。',
          takeaway: '看商业不能只看「峰值流水」，要看「淡季盈亏平衡点」和「已退场者的分母」。',
          followUps: [
            '普通人逛商场时，怎么 3 分钟粗略算一家小店到底赚不赚钱？',
            '幸存者偏差在理财和职业选择里是怎么坑人的？',
          ],
        },
        {
          id: 'lens-tea-barrier',
          domain: '竞争战略 · 护城河',
          title: '低门槛行业的宿命：没有壁垒的利润会被迅速拉平',
          teaser: '配方易模仿、启动资金几十万，注定走向残酷的价格战。',
          body:
            '经济学里有一个冷酷的规律：**凡是进入门槛低、产品同质化高、消费者切换成本几乎为零的行业，长期平均利润必然趋近于零。**\n\n' +
            '今天你研发出一款爆品水果茶，两周后整条街都能买到一模一样的原料包。没有供应链规模壁垒的小品牌，最终只能卷进「9.9 元补贴大战」，把原本微薄的毛利全部让渡给平台和消费者。',
          takeaway: '进入门槛低对创业者是诱惑，但对利润往往是毒药。',
          followUps: [
            '蜜雪冰城和瑞幸也是做低门槛饮品，它们靠什么建起了护城河？',
            '夫妻小店没有资金规模，有没有办法建立自己的小护城河？',
          ],
        },
      ],
    },
  },
  gapChecks: {
    'hb-kitchen': {
      summary: '你已经把炒菜里最核心的「热传导与控水」以及「界面不粘」两块物理基石串起来了！如果再补齐下面 2 块拼图，就能彻底打通 80% 家常菜的底层逻辑：',
      missing: [
        {
          title: '调味与鲜味协同（盐、糖、酸与谷氨酸的底层关系）',
          reason: '目前讲透了火候与口感，还没有沉淀“为什么少许糖能提鲜、为什么酸味能解腻”的味觉原理。',
          question: '为什么炒菜放一点点糖能提鲜？咸、甜、酸、鲜之间到底有什么底层搭配原理？',
        },
        {
          title: '切配几何与受热同步（刀工背后的传热速度）',
          reason: '同一锅菜里有的夹生、有的老掉，往往不是火候问题，而是切块厚薄决定的热穿透时间差。',
          question: '厨师总讲究把食材切得大小均匀，背后的热传导和成熟度原理是什么？',
        },
      ],
    },
    'hb-society': {
      summary: '你已经掌握了观察社会现象的两把极强透镜（符号消费 + 信号传递/位置博弈）。下面这 2 块核心拼图能帮你把“群体行为”和“商业激励”连成完整框架：',
      missing: [
        {
          title: '激励错位与委托-代理问题',
          reason: '很多看似荒谬的社会与商业现象（如低效加班、快招加盟），本质都是制定规则的人和承担后果的人利益不一致。',
          question: '为什么街上奶茶店和咖啡店越开越多，但听说大多数加盟店其实都在亏钱？',
        },
        {
          title: '幸存者偏差与统计直觉',
          reason: '刷短视频和看新闻时，极易把“被算法放大的极少数”误判成“社会常态”，需要一把反偏误透镜校准直觉。',
          question: '为什么刷社交媒体总觉得人人年入百万、创业暴富，背后的统计学和传播学原理是什么？',
        },
      ],
    },
  },
};

export function getDemoPack(lang = 'en') {
  if (lang === 'zh') return PACK_ZH;
  return PACK_EN;
}

export function getInitialHandbooks(lang = 'en') {
  return structuredClone(getDemoPack(lang).handbooks);
}

export function getDefaultProfile(lang = 'en') {
  return structuredClone(getDemoPack(lang).profile);
}

export function getSampleQuestions(lang = 'en') {
  return getDemoPack(lang).sampleQuestions;
}

export function getDemoExplorations(lang = 'en') {
  return getDemoPack(lang).explorations;
}

export function getDemoGapChecks(lang = 'en') {
  return getDemoPack(lang).gapChecks;
}
