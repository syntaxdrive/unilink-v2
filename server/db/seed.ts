import type { DatabaseSnapshot } from './schema.ts';

export function buildInitialSeed(db: DatabaseSnapshot): DatabaseSnapshot {
  const now = new Date();
  const hoursAgo = (h: number) => new Date(now.getTime() - h * 3600 * 1000).toISOString();
  const daysFromNow = (d: number) => new Date(now.getTime() + d * 24 * 3600 * 1000).toISOString();

  db.universities = [
    {
      id: 'uni_ui',
      name: 'University of Ibadan',
      shortName: 'UI',
      city: 'Ibadan',
      country: 'Nigeria',
      domain: 'ui.edu.ng',
      motto: 'Recte Sapere Fons',
      isActive: true,
      createdAt: hoursAgo(720),
    },
    {
      id: 'uni_unilag',
      name: 'University of Lagos',
      shortName: 'UNILAG',
      city: 'Lagos',
      country: 'Nigeria',
      domain: 'unilag.edu.ng',
      motto: 'In Deed and in Truth',
      isActive: true,
      createdAt: hoursAgo(720),
    },
    {
      id: 'uni_oau',
      name: 'Obafemi Awolowo University',
      shortName: 'OAU',
      city: 'Ile-Ife',
      country: 'Nigeria',
      domain: 'oauife.edu.ng',
      motto: 'For Learning and Culture',
      isActive: true,
      createdAt: hoursAgo(720),
    },
  ];

  db.faculties = [
    { id: 'fac_ui_sci', universityId: 'uni_ui', name: 'Faculty of Science', code: 'SCI' },
    { id: 'fac_ui_tech', universityId: 'uni_ui', name: 'Faculty of Technology', code: 'TECH' },
    { id: 'fac_ui_arts', universityId: 'uni_ui', name: 'Faculty of Arts', code: 'ARTS' },
    { id: 'fac_ui_soc', universityId: 'uni_ui', name: 'Faculty of The Social Sciences', code: 'SOC' },
    { id: 'fac_ui_med', universityId: 'uni_ui', name: 'College of Medicine', code: 'COM' },
    { id: 'fac_unilag_eng', universityId: 'uni_unilag', name: 'Faculty of Engineering', code: 'ENG' },
    { id: 'fac_unilag_sci', universityId: 'uni_unilag', name: 'Faculty of Science', code: 'SCI' },
    { id: 'fac_oau_tech', universityId: 'uni_oau', name: 'Faculty of Technology', code: 'TECH' },
  ];

  db.departments = [
    { id: 'dept_ui_csc', universityId: 'uni_ui', facultyId: 'fac_ui_sci', name: 'Computer Science', code: 'CSC' },
    { id: 'dept_ui_mat', universityId: 'uni_ui', facultyId: 'fac_ui_sci', name: 'Mathematics', code: 'MAT' },
    { id: 'dept_ui_eee', universityId: 'uni_ui', facultyId: 'fac_ui_tech', name: 'Electrical & Electronic Engineering', code: 'EEE' },
    { id: 'dept_ui_mec', universityId: 'uni_ui', facultyId: 'fac_ui_tech', name: 'Mechanical Engineering', code: 'MEE' },
    { id: 'dept_ui_eco', universityId: 'uni_ui', facultyId: 'fac_ui_soc', name: 'Economics', code: 'ECO' },
    { id: 'dept_ui_eng', universityId: 'uni_ui', facultyId: 'fac_ui_arts', name: 'English & Literary Studies', code: 'ENG' },
    { id: 'dept_ui_mbbs', universityId: 'uni_ui', facultyId: 'fac_ui_med', name: 'Medicine and Surgery', code: 'MED' },
    { id: 'dept_unilag_csc', universityId: 'uni_unilag', facultyId: 'fac_unilag_sci', name: 'Computer Sciences', code: 'CSC' },
    { id: 'dept_unilag_cpe', universityId: 'uni_unilag', facultyId: 'fac_unilag_eng', name: 'Computer Engineering', code: 'CPE' },
    { id: 'dept_oau_csc', universityId: 'uni_oau', facultyId: 'fac_oau_tech', name: 'Computer Science & Engineering', code: 'CSC' },
  ];

  db.programmes = [
    { id: 'prog_ui_csc', departmentId: 'dept_ui_csc', name: 'B.Sc. Computer Science', degreeType: 'B.Sc.', durationYears: 4 },
    { id: 'prog_ui_eee', departmentId: 'dept_ui_eee', name: 'B.Sc. Electrical & Electronic Engineering', degreeType: 'B.Sc.', durationYears: 5 },
    { id: 'prog_ui_eco', departmentId: 'dept_ui_eco', name: 'B.Sc. Economics', degreeType: 'B.Sc.', durationYears: 4 },
    { id: 'prog_ui_mbbs', departmentId: 'dept_ui_mbbs', name: 'MBBS Medicine & Surgery', degreeType: 'MBBS', durationYears: 6 },
  ];

  db.courses = [
    { id: 'crs_csc301', universityId: 'uni_ui', departmentId: 'dept_ui_csc', code: 'CSC 301', title: 'Data Structures & Algorithms', level: 300 },
    { id: 'crs_csc312', universityId: 'uni_ui', departmentId: 'dept_ui_csc', code: 'CSC 312', title: 'Operating Systems Architecture', level: 300 },
    { id: 'crs_eee204', universityId: 'uni_ui', departmentId: 'dept_ui_eee', code: 'EEE 204', title: 'Circuit Theory & Signals', level: 200 },
    { id: 'crs_eco201', universityId: 'uni_ui', departmentId: 'dept_ui_eco', code: 'ECO 201', title: 'Microeconomic Theory', level: 200 },
    { id: 'crs_mat101', universityId: 'uni_ui', departmentId: 'dept_ui_mat', code: 'MAT 101', title: 'Elementary Algebra & Trigonometry', level: 100 },
  ];

  // Showcase campus community profiles (cannot be logged into without user registration; no hardcoded passwords)
  db.users = [
    {
      id: 'usr_adeola',
      email: 'adeola.ogunleye@stu.ui.edu.ng',
      passwordHash: null,
      emailVerified: true,
      role: 'student',
      universityId: 'uni_ui',
      isSuspended: false,
      isShowcaseOnly: true,
      createdAt: hoursAgo(600),
      updatedAt: hoursAgo(12),
    },
    {
      id: 'usr_chinedu',
      email: 'chinedu.okafor@stu.ui.edu.ng',
      passwordHash: null,
      emailVerified: true,
      role: 'moderator',
      universityId: 'uni_ui',
      isSuspended: false,
      isShowcaseOnly: true,
      createdAt: hoursAgo(540),
      updatedAt: hoursAgo(10),
    },
    {
      id: 'usr_aisha',
      email: 'aisha.bello@stu.ui.edu.ng',
      passwordHash: null,
      emailVerified: true,
      role: 'student',
      universityId: 'uni_ui',
      isSuspended: false,
      isShowcaseOnly: true,
      createdAt: hoursAgo(480),
      updatedAt: hoursAgo(8),
    },
    {
      id: 'usr_tunde',
      email: 'tunde.bakare@live.unilag.edu.ng',
      passwordHash: null,
      emailVerified: true,
      role: 'student',
      universityId: 'uni_unilag',
      isSuspended: false,
      isShowcaseOnly: true,
      createdAt: hoursAgo(400),
      updatedAt: hoursAgo(6),
    },
  ];

  db.userProfiles = [
    {
      userId: 'usr_adeola',
      handle: 'adeola_csc',
      displayName: 'Adeola Ogunleye',
      universityId: 'uni_ui',
      facultyId: 'fac_ui_sci',
      departmentId: 'dept_ui_csc',
      level: 300,
      bio: '300L Computer Science at UI. Building distributed systems, reading at Kenneth Dike Library, and organizing campus hack nights.',
      interests: ['Algorithms', 'Systems', 'Open Source', 'Campus Tech'],
      avatarUrl: '',
      coverUrl: '/src/assets/images/unilink_campus_hero_1797010984133.jpg',
      visibility: 'public',
      verificationStatus: 'verified',
      updatedAt: hoursAgo(12),
    },
    {
      userId: 'usr_chinedu',
      handle: 'chinedu_eee',
      displayName: 'Chinedu Okafor',
      universityId: 'uni_ui',
      facultyId: 'fac_ui_tech',
      departmentId: 'dept_ui_eee',
      level: 400,
      bio: '400L EEE, Mellanby Hall. Embedded solar grids, study group lead, and Faculty of Tech campus moderator.',
      interests: ['Renewable Energy', 'Embedded C', 'Robotics', 'Mentorship'],
      avatarUrl: '',
      coverUrl: '/src/assets/images/challenge_hackathon_hall_1797010985233.jpg',
      visibility: 'public',
      verificationStatus: 'verified',
      isPodcastCreator: true,
      updatedAt: hoursAgo(10),
    },
    {
      userId: 'usr_aisha',
      handle: 'aisha_writes',
      displayName: 'Aisha Bello',
      universityId: 'uni_ui',
      facultyId: 'fac_ui_arts',
      departmentId: 'dept_ui_eng',
      level: 200,
      bio: '200L English & Literary Studies, Queen Idia Hall. Fiction writer on StoryMode & host of Ibadan Campus Voices podcast.',
      interests: ['Campus Fiction', 'Podcasting', 'Literature', 'Journalism'],
      avatarUrl: '',
      coverUrl: '/src/assets/images/storymode_campus_night_1797010984447.jpg',
      visibility: 'public',
      verificationStatus: 'verified',
      isPodcastCreator: true,
      updatedAt: hoursAgo(8),
    },
    {
      userId: 'usr_tunde',
      handle: 'tunde_lag',
      displayName: 'Tunde Bakare',
      universityId: 'uni_unilag',
      facultyId: 'fac_unilag_eng',
      departmentId: 'dept_unilag_cpe',
      level: 400,
      bio: 'Computer Engineering at UNILAG. Collaborating across campuses on fintech internships and open past-question archives.',
      interests: ['Product Design', 'Internships', 'Fintech', 'Hackathons'],
      avatarUrl: '',
      coverUrl: '/src/assets/images/unilink_campus_hero_1797010984133.jpg',
      visibility: 'public',
      verificationStatus: 'verified',
      updatedAt: hoursAgo(6),
    },
  ];

  db.follows = [
    { id: 'fol_1', followerId: 'usr_chinedu', targetUserId: 'usr_adeola', createdAt: hoursAgo(200) },
    { id: 'fol_2', followerId: 'usr_aisha', targetUserId: 'usr_adeola', createdAt: hoursAgo(180) },
    { id: 'fol_3', followerId: 'usr_adeola', targetUserId: 'usr_chinedu', createdAt: hoursAgo(170) },
    { id: 'fol_4', followerId: 'usr_adeola', targetUserId: 'usr_aisha', createdAt: hoursAgo(160) },
  ];

  db.posts = [
    {
      id: 'post_1',
      universityId: 'uni_ui',
      authorId: 'usr_adeola',
      content:
        'Just uploaded clean typed solutions for CSC 301 (2021–2025) past questions in the Academic Library. Focus on dynamic programming and Dijkstra shortest-path proofs before Friday test! #UI #CSC301 #StudyTogether',
      hashtags: ['UI', 'CSC301', 'StudyTogether'],
      mentions: [],
      media: [
        {
          id: 'med_1',
          type: 'image',
          url: '/src/assets/images/unilink_campus_hero_1797010984133.jpg',
          alt: 'University of Ibadan campus walkway with students',
        },
      ],
      isEdited: false,
      deletedAt: null,
      createdAt: hoursAgo(3),
      updatedAt: hoursAgo(3),
    },
    {
      id: 'post_2',
      universityId: 'uni_ui',
      authorId: 'usr_chinedu',
      content:
        'Reminder to teams entering the Ibadan Clean Energy & Campus Tech Challenge: submissions close in 6 days. Keep prototypes lightweight so judges can test them over 3G mobile connections. #CampusChallenge #UITech',
      hashtags: ['CampusChallenge', 'UITech'],
      mentions: [],
      media: [
        {
          id: 'med_2',
          type: 'image',
          url: '/src/assets/images/challenge_hackathon_hall_1797010985233.jpg',
          alt: 'University students collaborating in innovation hall',
        },
      ],
      isEdited: false,
      deletedAt: null,
      createdAt: hoursAgo(7),
      updatedAt: hoursAgo(7),
    },
    {
      id: 'post_3',
      universityId: 'uni_ui',
      authorId: 'usr_aisha',
      content:
        'Chapter 1 of "Lanterns Behind Kenneth Dike" is now live on StoryMode. Your choices decide whether Tobi reveals the missing faculty archive or protects his roommate. Read & drop your ending path! #StoryMode #UICampus',
      hashtags: ['StoryMode', 'UICampus'],
      mentions: [],
      media: [],
      isEdited: false,
      deletedAt: null,
      createdAt: hoursAgo(11),
      updatedAt: hoursAgo(11),
    },
    {
      id: 'post_4',
      universityId: 'uni_unilag',
      authorId: 'usr_tunde',
      content:
        'Inter-university shoutout to everyone preparing for SWE & Engineering summer internships across UI, UNILAG, and OAU. Updated the Careers board with 3 verified Lagos & remote student roles. #Internships #NigerianStudents',
      hashtags: ['Internships', 'NigerianStudents'],
      mentions: [],
      media: [],
      isEdited: false,
      deletedAt: null,
      createdAt: hoursAgo(18),
      updatedAt: hoursAgo(18),
    },
  ];

  db.comments = [
    {
      id: 'cmt_1',
      postId: 'post_1',
      parentCommentId: null,
      authorId: 'usr_chinedu',
      content: 'Saved me hours tonight! Especially the graph traversal walkthrough.',
      deletedAt: null,
      createdAt: hoursAgo(2),
    },
    {
      id: 'cmt_2',
      postId: 'post_1',
      parentCommentId: 'cmt_1',
      authorId: 'usr_adeola',
      content: 'Glad it helped! Meet at Tech Lecture Theatre by 4pm if anyone wants a whiteboard review.',
      deletedAt: null,
      createdAt: hoursAgo(1),
    },
  ];

  db.reactions = [
    { id: 'rct_1', postId: 'post_1', userId: 'usr_chinedu', type: 'celebrate', createdAt: hoursAgo(2) },
    { id: 'rct_2', postId: 'post_1', userId: 'usr_aisha', type: 'like', createdAt: hoursAgo(2) },
    { id: 'rct_3', postId: 'post_2', userId: 'usr_adeola', type: 'insightful', createdAt: hoursAgo(5) },
  ];

  db.marketplaceCategories = [
    { id: 'cat_tech', name: 'Electronics & Laptops', slug: 'electronics' },
    { id: 'cat_books', name: 'Textbooks & Lab Gear', slug: 'textbooks' },
    { id: 'cat_hostel', name: 'Hostel Essentials', slug: 'hostel' },
    { id: 'cat_services', name: 'Tutoring & Services', slug: 'services' },
  ];

  db.marketplaceListings = [
    {
      id: 'mkt_1',
      universityId: 'uni_ui',
      sellerId: 'usr_adeola',
      categoryId: 'cat_tech',
      title: 'HP EliteBook 840 G6 (16GB RAM / 512GB SSD)',
      description: 'Clean battery (5+ hours), ideal for CSC/Engineering coursework. Available for physical inspection at Zik Hall or Faculty of Science.',
      priceNgn: 285000,
      condition: 'fairly_used',
      campusLocation: 'Faculty of Science, UI',
      imageUrl: '/src/assets/images/marketplace_laptop_desk_1797010983880.jpg',
      status: 'active',
      expiresAt: daysFromNow(21),
      deletedAt: null,
      createdAt: hoursAgo(14),
      updatedAt: hoursAgo(14),
    },
    {
      id: 'mkt_2',
      universityId: 'uni_ui',
      sellerId: 'usr_chinedu',
      categoryId: 'cat_books',
      title: 'Engineering Circuit Analysis + Casio fx-991EX Bundle',
      description: 'Hardcover textbook in crisp condition with original Casio scientific calculator. Meet-up around Mellanby Hall.',
      priceNgn: 18500,
      condition: 'fairly_used',
      campusLocation: 'Mellanby Hall, UI',
      imageUrl: '/src/assets/images/marketplace_laptop_desk_1797010983880.jpg',
      status: 'active',
      expiresAt: daysFromNow(30),
      deletedAt: null,
      createdAt: hoursAgo(26),
      updatedAt: hoursAgo(26),
    },
    {
      id: 'mkt_3',
      universityId: 'uni_ui',
      sellerId: 'usr_aisha',
      categoryId: 'cat_hostel',
      title: 'Rechargeable LED Study Lamp + Power Bank (20,000mAh)',
      description: 'Reliable overnight reading combo for hostel exam prep. Tested and holding full charge.',
      priceNgn: 22000,
      condition: 'new',
      campusLocation: 'Queen Idia Hall, UI',
      imageUrl: '/src/assets/images/marketplace_laptop_desk_1797010983880.jpg',
      status: 'active',
      expiresAt: daysFromNow(18),
      deletedAt: null,
      createdAt: hoursAgo(40),
      updatedAt: hoursAgo(40),
    },
  ];

  db.stories = [
    {
      id: 'sty_1',
      universityId: 'uni_ui',
      authorId: 'usr_aisha',
      title: 'Lanterns Behind Kenneth Dike',
      synopsis: 'A late-night reading session turns into a campus mystery when an unindexed 1962 ledger surfaces inside the old library annex.',
      genre: 'Campus Mystery',
      storyType: 'interactive',
      coverUrl: '/src/assets/images/storymode_campus_night_1797010984447.jpg',
      startNodeId: 'node_1',
      chapters: [
        { id: 'chap_1', order: 1, title: 'The Rain at Trenchard Hall', summary: 'Midnight shadows and a locked drawer.', entryNodeId: 'node_1' },
        { id: 'chap_2', order: 2, title: 'The Archive Decision', summary: 'Truth or loyalty before sunrise.', entryNodeId: 'node_2a' },
      ],
      nodes: {
        node_1: {
          id: 'node_1',
          chapterId: 'chap_1',
          title: 'The Rain at Trenchard Hall',
          narrative:
            'Rain drums against the stone colonnade outside Kenneth Dike Library. While shelving reference journals with your study partner Kunle, a brass-bound ledger slips from behind an oak panel. Inside is a handwritten map leading beneath Trenchard Hall—and your faculty advisor’s initials on the margin.',
          isEnding: false,
          choices: [
            { id: 'ch_1a', label: 'Photograph the pages and confront your advisor at dawn', nextNodeId: 'node_2a' },
            { id: 'ch_1b', label: 'Follow the map quietly with Kunle before security locks the wing', nextNodeId: 'node_2b' },
          ],
        },
        node_2a: {
          id: 'node_2a',
          chapterId: 'chap_2',
          title: 'Office Hours at 8:00 AM',
          narrative:
            'Dr. Balogun stares at the photograph in silence before unlocking a glass cabinet. The ledger wasn’t hidden out of malice—it documented the founding student endowment that funded the department’s first scholarships, preserved during the 1960s renovations. Together, you submit it to the University Heritage Archive.',
          isEnding: true,
          choices: [],
        },
        node_2b: {
          id: 'node_2b',
          chapterId: 'chap_2',
          title: 'Below the Old Stone Steps',
          narrative:
            'By flashlight, the stone passage opens into a dry vault holding boxes of early Ibadan student newspapers, vinyl convocation speeches, and uncollected medals. You notify the Chief Librarian, earning the inaugural Student Archivist Fellowship.',
          isEnding: true,
          choices: [],
        },
      },
      createdAt: hoursAgo(48),
      updatedAt: hoursAgo(12),
    },
  ];

  db.podcasts = [
    {
      id: 'pod_1',
      universityId: 'uni_ui',
      creatorId: 'usr_aisha',
      title: 'Ibadan Campus Voices',
      description: 'Weekly conversations with UI researchers, student founders, and hostel storytellers—compressed for fast low-data listening.',
      category: 'Campus Culture',
      coverUrl: '/src/assets/images/podcast_campus_studio_1797010985001.jpg',
      createdAt: hoursAgo(120),
    },
    {
      id: 'pod_2',
      universityId: 'uni_ui',
      creatorId: 'usr_chinedu',
      title: 'Build From Hostel',
      description: 'Practical engineering, internships, and shipping real software from Nigerian university campuses.',
      category: 'Technology & Careers',
      coverUrl: '/src/assets/images/podcast_campus_studio_1797010985001.jpg',
      createdAt: hoursAgo(90),
    },
  ];

  db.podcastEpisodes = [
    {
      id: 'ep_1',
      podcastId: 'pod_1',
      title: 'Ep. 1 — Surviving First Semester Finals Without Burning Out',
      description: 'Practical study pacing, midnight reading spots around UI, and peer study accountability.',
      audioUrl: '/api/podcasts/sample-audio/ep_1',
      durationSeconds: 18,
      episodeNumber: 1,
      publishedAt: hoursAgo(60),
    },
    {
      id: 'ep_2',
      podcastId: 'pod_2',
      title: 'Ep. 4 — Landing Remote Engineering Internships as a 300L Student',
      description: 'How to structure portfolio projects, open-source contributions, and technical interviews.',
      audioUrl: '/api/podcasts/sample-audio/ep_2',
      durationSeconds: 18,
      episodeNumber: 4,
      publishedAt: hoursAgo(24),
    },
  ];

  db.challenges = [
    {
      id: 'chl_1',
      universityId: 'uni_ui',
      creatorId: 'usr_chinedu',
      title: 'Ibadan Low-Data Campus Utility Challenge',
      description: 'Build a lightweight web or hardware tool that solves a real campus bottleneck (shuttle tracking, timetable sync, or hostel power monitoring) under 150KB page weight.',
      category: 'Software & Engineering',
      prizeLabel: '₦250,000 Innovation Grant + Lab Mentorship',
      bannerUrl: '/src/assets/images/challenge_hackathon_hall_1797010985233.jpg',
      deadlineAt: daysFromNow(14),
      status: 'open',
      createdAt: hoursAgo(96),
    },
  ];

  db.challengeSubmissions = [
    {
      id: 'sub_1',
      challengeId: 'chl_1',
      authorId: 'usr_adeola',
      title: 'UI ShuttlePulse — 42KB Live Route Estimator',
      summary: 'Crowd-verified bus wait estimator for Gate-to-SUB and Kuti-to-Tech routes using minimal JSON payloads.',
      linkUrl: 'https://github.com/example/shuttlepulse-ui',
      deletedAt: null,
      createdAt: hoursAgo(30),
    },
  ];

  db.challengeVotes = [
    {
      id: 'vote_1',
      challengeId: 'chl_1',
      submissionId: 'sub_1',
      userId: 'usr_aisha',
      createdAt: hoursAgo(10),
    },
  ];

  db.academicResources = [
    {
      id: 'res_1',
      universityId: 'uni_ui',
      facultyId: 'fac_ui_sci',
      departmentId: 'dept_ui_csc',
      courseCode: 'CSC 301',
      courseTitle: 'Data Structures & Algorithms',
      level: 300,
      title: 'CSC 301 Past Questions & Annotated Solutions (2021–2025)',
      description: 'Includes worked recurrence relations, AVL tree rotations, and graph algorithm complexity proofs.',
      resourceType: 'past_question',
      fileUrl: '/api/library/download-pack/res_1',
      fileSizeKb: 148,
      uploaderId: 'usr_adeola',
      downloadCount: 142,
      deletedAt: null,
      createdAt: hoursAgo(72),
    },
    {
      id: 'res_2',
      universityId: 'uni_ui',
      facultyId: 'fac_ui_tech',
      departmentId: 'dept_ui_eee',
      courseCode: 'EEE 204',
      courseTitle: 'Circuit Theory & Signals',
      level: 200,
      title: 'EEE 204 Laplace Transform & Nodal Analysis Cheat Sheet',
      description: 'Concise 6-page summary covering Thevenin equivalents, transient RL/RC circuits, and Bode plot sketching.',
      resourceType: 'study_guide',
      fileUrl: '/api/library/download-pack/res_2',
      fileSizeKb: 96,
      uploaderId: 'usr_chinedu',
      downloadCount: 89,
      deletedAt: null,
      createdAt: hoursAgo(110),
    },
    {
      id: 'res_3',
      universityId: 'uni_ui',
      facultyId: 'fac_ui_soc',
      departmentId: 'dept_ui_eco',
      courseCode: 'ECO 201',
      courseTitle: 'Microeconomic Theory',
      level: 200,
      title: 'ECO 201 Consumer Equilibrium & Elasticity Lecture Notes',
      description: 'Typed lecture notes with worked Nigerian market case problems and marginal utility derivations.',
      resourceType: 'lecture_note',
      fileUrl: '/api/library/download-pack/res_3',
      fileSizeKb: 112,
      uploaderId: 'usr_aisha',
      downloadCount: 64,
      deletedAt: null,
      createdAt: hoursAgo(140),
    },
  ];

  db.resourceRatings = [
    { id: 'rr_1', resourceId: 'res_1', userId: 'usr_chinedu', rating: 5, feedback: 'Super clear dynamic programming steps.', createdAt: hoursAgo(20) },
    { id: 'rr_2', resourceId: 'res_1', userId: 'usr_aisha', rating: 5, feedback: 'Saved our study group.', createdAt: hoursAgo(15) },
  ];

  db.opportunities = [
    {
      id: 'opp_1',
      universityId: 'uni_ui',
      submittedBy: 'usr_tunde',
      title: 'Software Engineering Summer Intern (Backend & Cloud)',
      organization: 'Paystack / Lagos',
      type: 'internship',
      location: 'Lagos / Hybrid',
      deadlineAt: daysFromNow(25),
      description: 'Paid 12-week engineering internship open to 300L and 400L Nigerian university students in Computer Science or Engineering.',
      applyUrl: 'https://paystack.com/careers',
      status: 'approved',
      createdAt: hoursAgo(36),
    },
    {
      id: 'opp_2',
      universityId: 'uni_ui',
      submittedBy: 'usr_chinedu',
      title: 'MTN Foundation Science & Technology Scholarship',
      organization: 'MTN Nigeria Foundation',
      type: 'scholarship',
      location: 'Nationwide',
      deadlineAt: daysFromNow(40),
      description: 'Annual tuition & academic grant for 200L–400L STEM undergraduates in accredited Nigerian public universities with 3.5+ CGPA.',
      applyUrl: 'https://www.mtn.ng/foundation',
      status: 'approved',
      createdAt: hoursAgo(80),
    },
    {
      id: 'opp_3',
      universityId: 'uni_ui',
      submittedBy: 'usr_adeola',
      title: 'Campus Research Assistant — Applied NLP Lab',
      organization: 'UI Computer Science Department',
      type: 'campus_job',
      location: 'University of Ibadan',
      deadlineAt: daysFromNow(12),
      description: 'Part-time paid undergraduate research role supporting Yoruba/English corpus curation and evaluation benchmarks.',
      applyUrl: 'https://ui.edu.ng',
      status: 'approved',
      createdAt: hoursAgo(16),
    },
  ];

  db.events = [
    {
      id: 'evt_1',
      universityId: 'uni_ui',
      title: 'First Semester Course Registration Deadline Notice',
      category: 'announcement',
      organizer: 'UI Academic Affairs Office',
      location: 'University Portal / Faculty Offices',
      startsAt: daysFromNow(5),
      description: 'All returning and fresh students are advised to finalize departmental course registration and print signed slips before Friday 5:00 PM.',
      bannerUrl: '/src/assets/images/unilink_campus_hero_1797010984133.jpg',
      createdBy: 'usr_chinedu',
      createdAt: hoursAgo(20),
    },
    {
      id: 'evt_2',
      universityId: 'uni_ui',
      title: 'Ibadan Student Builders Demo Day & Career Fair',
      category: 'event',
      organizer: 'UI Tech & Innovation Community',
      location: 'Trenchard Hall, University of Ibadan',
      startsAt: daysFromNow(9),
      description: 'Live product demos, lightning talks from alumni engineers, and CV review booths for 200L–500L students.',
      bannerUrl: '/src/assets/images/challenge_hackathon_hall_1797010985233.jpg',
      createdBy: 'usr_adeola',
      createdAt: hoursAgo(14),
    },
    {
      id: 'evt_3',
      universityId: 'uni_ui',
      title: 'Kenneth Dike Library Extends Exam Season Hours to Midnight',
      category: 'news',
      organizer: 'UI Library Services',
      location: 'Kenneth Dike Library',
      startsAt: daysFromNow(1),
      description: 'Effective Monday, the main reading halls will stay open until 12:00 AM daily with dedicated quiet study zones and backup power.',
      bannerUrl: '/src/assets/images/storymode_campus_night_1797010984447.jpg',
      createdBy: 'usr_aisha',
      createdAt: hoursAgo(8),
    },
  ];

  db.studyRooms = [
    {
      id: 'room_csc301',
      universityId: 'uni_ui',
      creatorId: 'usr_adeola',
      title: 'CSC 301 Graphs & Dynamic Programming Prep',
      courseCode: 'CSC 301',
      description: 'Shared offline-friendly whiteboard, Dijkstra walkthrough notes, and quick audio recaps for Friday test.',
      isPublic: true,
      memberIds: ['usr_adeola', 'usr_chinedu', 'usr_aisha'],
      invitedUserIds: [],
      whiteboardStrokes: [
        {
          id: 'stk_seed_1',
          tool: 'rect',
          color: '#065f46',
          width: 3,
          points: [
            { x: 48, y: 48 },
            { x: 250, y: 120 },
          ],
          authorId: 'usr_adeola',
          authorName: 'Adeola Ogunleye',
          createdAt: hoursAgo(4),
        },
        {
          id: 'stk_seed_2',
          tool: 'text',
          color: '#171717',
          width: 14,
          points: [{ x: 64, y: 88 }],
          text: 'Dijkstra: O((V + E) log V) with min-heap',
          authorId: 'usr_adeola',
          authorName: 'Adeola Ogunleye',
          createdAt: hoursAgo(4),
        },
      ],
      documents: [
        {
          id: 'doc_seed_1',
          title: 'Key Complexity Cheatsheet',
          content:
            '1. BFS / DFS: O(V + E)\n2. Dijkstra (non-negative weights): O((V + E) log V)\n3. Bellman-Ford (negative edges allowed): O(VE)\n4. Knapsack 0/1 DP: O(nW) time, O(W) rolling 1D space.',
          updatedBy: 'usr_adeola',
          updatedByName: 'Adeola Ogunleye',
          updatedAt: hoursAgo(3),
        },
      ],
      voiceNotes: [],
      messages: [
        {
          id: 'rmsg_1',
          senderId: 'usr_adeola',
          senderName: 'Adeola Ogunleye',
          senderAvatar: '',
          content: 'Drop your toughest past question proofs on the whiteboard—works offline once opened!',
          createdAt: hoursAgo(3),
        },
      ],
      createdAt: hoursAgo(12),
      updatedAt: hoursAgo(3),
    },
  ];

  db.communities = [
    {
      id: 'comm_nacoss_ui',
      universityId: 'uni_ui',
      departmentId: 'dept_ui_csc',
      name: 'NACOSS — UI Computer Science',
      slug: 'nacoss-ui',
      category: 'departmental',
      description: 'Official departmental association hub for UI Computer Science students: lab schedules, hackathons, and past-question drives.',
      coverUrl: '/src/assets/images/challenge_hackathon_hall_1797010985233.jpg',
      creatorId: 'usr_adeola',
      memberIds: ['usr_adeola', 'usr_chinedu'],
      createdAt: hoursAgo(240),
    },
    {
      id: 'comm_tech_ui',
      universityId: 'uni_ui',
      departmentId: 'dept_ui_eee',
      name: 'Faculty of Technology Builders',
      slug: 'ui-faculty-tech',
      category: 'faculty',
      description: 'Cross-departmental engineering society across EEE, Mechanical, and Industrial engineering at UI.',
      coverUrl: '/src/assets/images/unilink_campus_hero_1797010984133.jpg',
      creatorId: 'usr_chinedu',
      memberIds: ['usr_chinedu', 'usr_adeola'],
      createdAt: hoursAgo(190),
    },
    {
      id: 'comm_literary_ui',
      universityId: 'uni_ui',
      departmentId: 'dept_ui_eng',
      name: 'Ibadan Literary & Debate Circle',
      slug: 'ibadan-literary-circle',
      category: 'club',
      description: 'Campus writers, poets, StoryMode contributors, and inter-varsity debate prep every Thursday evening.',
      coverUrl: '/src/assets/images/storymode_campus_night_1797010984447.jpg',
      creatorId: 'usr_aisha',
      memberIds: ['usr_aisha', 'usr_tunde'],
      createdAt: hoursAgo(150),
    },
  ];

  db.communityPosts = [
    {
      id: 'cpost_1',
      communityId: 'comm_nacoss_ui',
      authorId: 'usr_adeola',
      content: 'Welcome 100L–400L CSC students! Fresh CSC 301 dynamic programming walkthroughs are live in the Library and Study Room.',
      isPinned: true,
      createdAt: hoursAgo(18),
    },
  ];

  return db;
}
