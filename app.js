(function () {
  'use strict';

  var config = window.SUPABASE_CONFIG || {};
  var supabaseClient = null;
  var currentUser = null;
  var currentProfile = null;
  var currentRole = null;
  var pages = ['dashboard', 'subjects', 'courses', 'schedule', 'grades', 'attendance', 'calendar', 'profile', 'announcements', 'support'];
  var adminPages = ['dashboard', 'requests', 'students', 'programs', 'subjects', 'schedules', 'enrollments', 'attendance', 'calendar', 'announcements', 'support'];
  var isPasswordRecovery = false;

  function $(id) { return document.getElementById(id); }

  function esc(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, function (char) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char];
    });
  }

  function renderCalendarEvent(item) {
    return '<article class="announcement calendar-event"><div class="announcement-meta"><h3>' + esc(item.title) +
      '</h3><time>' + esc(formatDateOnly(item.event_date)) + '</time></div><p>' + esc(item.description || '') + '</p></article>';
  }

  function setNotice(id, message, kind) {
    var notice = $(id);
    notice.textContent = message;
    notice.dataset.kind = kind || 'info';
    notice.hidden = !message;
  }

  function clearLegacySampleData() {
    try {
      localStorage.removeItem('enrollmentDesk.v1');
    } catch (error) {
      console.warn('Could not remove the old sample-data entry from browser storage.', error);
    }
  }

  function setAuthMode(mode) {
    var isSignup = mode === 'signup';
    $('login-form').hidden = isSignup;
    $('signup-form').hidden = !isSignup;
    $('reset-form').hidden = true;
    $('update-password-form').hidden = true;
    document.querySelector('.auth-switch').hidden = false;
    $('auth-title').textContent = isSignup ? 'Start your enrollment request' : 'Welcome back';
    $('auth-subtitle').textContent = isSignup
      ? 'Submit your student details for school verification.'
      : 'Sign in with your college email address.';
    document.querySelectorAll('[data-auth-mode]').forEach(function (button) {
      button.setAttribute('aria-pressed', String(button.getAttribute('data-auth-mode') === mode));
    });
    $('login-form').reset();
    $('signup-form').reset();
    setNotice('auth-message', '', 'info');
    if (!config.url || !config.anonKey) showSetupMessage();
  }

  function showResetForm() {
    $('login-form').hidden = true;
    $('signup-form').hidden = true;
    $('reset-form').hidden = false;
    $('update-password-form').hidden = true;
    document.querySelector('.auth-switch').hidden = true;
    $('auth-title').textContent = 'Reset your password';
    $('auth-subtitle').textContent = 'We’ll email a secure link if an account matches that address.';
    setNotice('auth-message', '', 'info');
  }

  function showPasswordUpdateForm() {
    $('auth-view').hidden = false;
    $('portal-view').hidden = true;
    $('login-form').hidden = true;
    $('signup-form').hidden = true;
    $('reset-form').hidden = true;
    $('update-password-form').hidden = false;
    document.querySelector('.auth-switch').hidden = true;
    $('auth-title').textContent = 'Choose a new password';
    $('auth-subtitle').textContent = 'Use a password you have not used before.';
  }

  function setPage(name) {
    if (!currentProfile || currentProfile.status !== 'active' || pages.indexOf(name) < 0) return;
    pages.forEach(function (page) {
      $('page-' + page).hidden = page !== name;
      var button = document.querySelector('[data-page="' + page + '"]');
      if (button) {
        if (page === name) button.setAttribute('aria-current', 'page');
        else button.removeAttribute('aria-current');
      }
    });
    setNotice('portal-message', '', 'info');
    loadPage(name).catch(function (error) {
      console.error('Could not load the ' + name + ' page.', error);
      setNotice('portal-message', 'We could not load this page. Please try again or contact student services.', 'error');
    });
  }

  function isAdmin() {
    return currentRole === 'admin' || currentRole === 'registrar';
  }

  function setAdminPage(name) {
    if (!isAdmin() || adminPages.indexOf(name) < 0) return;
    adminPages.forEach(function (page) {
      $('admin-page-' + page).hidden = page !== name;
      document.querySelectorAll('[data-admin-page="' + page + '"]').forEach(function (button) {
        if (page === name) button.setAttribute('aria-current', 'page');
        else button.removeAttribute('aria-current');
      });
    });
    setNotice('admin-message', '', 'info');
    loadAdminPage(name).catch(function (error) {
      console.error('Could not load the admin ' + name + ' page.', error);
      setNotice('admin-message', 'This admin page could not be loaded. Please try again.', 'error');
    });
  }

  function writeRows(target, rows, columns, emptyMessage) {
    target.innerHTML = rows.length ? rows.join('') :
      '<tr><td class="empty-state" colspan="' + columns + '">' + esc(emptyMessage) + '</td></tr>';
  }

  function formatDate(value) {
    if (!value) return '';
    var date = new Date(value);
    return isNaN(date.getTime()) ? '' : date.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
  }

  function formatDateOnly(value) {
    if (!value) return '';
    var date = new Date(value + 'T00:00:00');
    return isNaN(date.getTime()) ? '' : date.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
  }

  function renderAnnouncement(item) {
    return '<article class="announcement"><div class="announcement-meta"><h3>' + esc(item.title) +
      '</h3><time>' + esc(formatDate(item.published_at)) + '</time></div><p>' + esc(item.body) + '</p></article>';
  }

  async function loadAnnouncements(target) {
    var result = await supabaseClient
      .from('announcements')
      .select('title, body, published_at')
      .order('published_at', { ascending: false });
    if (result.error) throw result.error;
    target.innerHTML = result.data.length
      ? result.data.map(renderAnnouncement).join('')
      : '<p class="empty-state">There are no announcements for your account yet.</p>';
  }

  async function loadPage(name) {
    if (name === 'dashboard') {
      var enrollmentResult = await supabaseClient
        .from('enrollments')
        .select('id', { count: 'exact', head: true });
      if (enrollmentResult.error) throw enrollmentResult.error;
      $('summary-subject-count').textContent = String(enrollmentResult.count || 0);
      await loadAnnouncements($('dashboard-announcements'));
    } else if (name === 'subjects') {
      var subjectsResult = await supabaseClient
        .from('enrollments')
        .select('grade, subjects(code, title, units, term, instructor)')
        .order('created_at', { ascending: true });
      if (subjectsResult.error) throw subjectsResult.error;
      writeRows($('subjects-body'), subjectsResult.data.map(function (enrollment) {
        var subject = enrollment.subjects || {};
        return '<tr><td>' + esc(subject.code) + '</td><td>' + esc(subject.title) + '</td><td>' +
          esc(subject.units) + '</td><td>' + esc(subject.term) + '</td><td>' + esc(subject.instructor) + '</td></tr>';
      }), 5, 'No subjects have been assigned to your account yet.');
    } else if (name === 'courses') {
      setNotice('courses-message', '', 'info');
      var catalogResult = await supabaseClient
        .from('subjects')
        .select('id, code, title, units, term, instructor, academic_year, year_level, program_id')
        .order('code');
      if (catalogResult.error) throw catalogResult.error;
      var enrollmentResult = await supabaseClient
        .from('enrollments')
        .select('subject_id')
        .eq('student_id', currentUser.id);
      if (enrollmentResult.error) throw enrollmentResult.error;
      var enrolledIds = (enrollmentResult.data || []).map(function (item) { return item.subject_id; });
      var available = (catalogResult.data || []).filter(function (subject) {
        return subject.program_id === currentProfile.program_id &&
          Number(subject.year_level) === Number(currentProfile.year_level) &&
          (!subject.academic_year || subject.academic_year === currentProfile.academic_year);
      });
      $('course-catalog').innerHTML = available.length ? available.map(function (subject) {
        var enrolled = enrolledIds.indexOf(subject.id) >= 0;
        return '<article class="course-card">' +
          '<div><div class="course-card-header"><span class="course-code">' + esc(subject.code) + '</span>' +
          (enrolled ? '<span class="course-status">Registered</span>' : '') + '</div>' +
          '<h2>' + esc(subject.title) + '</h2><div class="course-meta">' +
          '<span>' + esc(subject.units) + ' units</span><span>' + esc(subject.term || 'Term to be confirmed') + '</span>' +
          '<span>' + esc(subject.instructor || 'Instructor to be assigned') + '</span></div></div>' +
          (enrolled
            ? '<button class="button button-outline" type="button" data-course-action="drop" data-course-id="' + esc(subject.id) + '">Drop course</button>'
            : '<button class="button button-primary" type="button" data-course-action="register" data-course-id="' + esc(subject.id) + '">Register</button>') +
          '</article>';
      }).join('') : '<p class="empty-state">No courses are available for your program, year level, and academic year.</p>';
    } else if (name === 'schedule') {
      var scheduleResult = await supabaseClient
        .from('enrollments')
        .select('subjects(code, title, class_schedules(day_of_week, start_time, end_time, room, instructor))');
      if (scheduleResult.error) throw scheduleResult.error;
      var meetings = [];
      scheduleResult.data.forEach(function (enrollment) {
        var subject = enrollment.subjects || {};
        (subject.class_schedules || []).forEach(function (meeting) {
          meetings.push({ subject: subject, meeting: meeting });
        });
      });
      meetings.sort(function (a, b) {
        return a.meeting.day_of_week.localeCompare(b.meeting.day_of_week) ||
          a.meeting.start_time.localeCompare(b.meeting.start_time);
      });
      writeRows($('schedule-body'), meetings.map(function (entry) {
        var meeting = entry.meeting;
        return '<tr><td>' + esc(meeting.day_of_week) + '</td><td>' + esc(meeting.start_time) +
          '–' + esc(meeting.end_time) + '</td><td>' + esc(entry.subject.code + ' · ' + entry.subject.title) +
          '</td><td>' + esc(meeting.room) + '</td><td>' + esc(meeting.instructor || entry.subject.instructor) + '</td></tr>';
      }), 5, 'No class meetings have been published for your subjects.');
    } else if (name === 'grades') {
      var gradesResult = await supabaseClient
        .from('enrollments')
        .select('grade, subjects(code, title, term)')
        .order('created_at', { ascending: true });
      if (gradesResult.error) throw gradesResult.error;
      writeRows($('grades-body'), gradesResult.data.map(function (enrollment) {
        var subject = enrollment.subjects || {};
        return '<tr><td>' + esc(subject.code) + '</td><td>' + esc(subject.title) + '</td><td>' +
          esc(subject.term) + '</td><td>' + esc(enrollment.grade || 'Not released') + '</td></tr>';
      }), 4, 'No grades have been released to your account yet.');
    } else if (name === 'attendance') {
      var attendanceResult = await supabaseClient.from('attendance_records')
        .select('attendance_date, status, note, subjects(code, title)')
        .order('attendance_date', { ascending: false });
      if (attendanceResult.error) throw attendanceResult.error;
      writeRows($('attendance-body'), (attendanceResult.data || []).map(function (record) {
        var subject = record.subjects || {};
        return '<tr><td>' + esc(formatDateOnly(record.attendance_date)) + '</td><td>' +
          esc(subject.code + ' · ' + subject.title) + '</td><td><span class="status-label" data-status="' +
          esc(record.status) + '">' + esc(record.status) + '</span></td><td>' + esc(record.note || '—') + '</td></tr>';
      }), 4, 'No attendance records have been published yet.');
    } else if (name === 'calendar') {
      var calendarResult = await supabaseClient.from('calendar_events')
        .select('title, description, event_date')
        .order('event_date');
      if (calendarResult.error) throw calendarResult.error;
      $('calendar-events-list').innerHTML = calendarResult.data.length
        ? calendarResult.data.map(renderCalendarEvent).join('')
        : '<p class="empty-state">There are no upcoming academic calendar events.</p>';
    } else if (name === 'profile') {
      $('profile-name').textContent = currentProfile.full_name;
      $('profile-student-number').textContent = currentProfile.student_number || 'Pending assignment';
      $('profile-email').textContent = currentUser.email || '';
      $('profile-program').textContent = programName(currentProfile);
      $('profile-year').textContent = 'Year ' + currentProfile.year_level;
      $('profile-academic-year').textContent = currentProfile.academic_year;
      $('profile-age').textContent = currentProfile.age || '—';
    } else if (name === 'announcements') {
      await loadAnnouncements($('announcements-list'));
    } else if (name === 'support') {
      var supportResult = await supabaseClient.from('support_requests')
        .select('subject, status, created_at')
        .order('created_at', { ascending: false });
      if (supportResult.error) throw supportResult.error;
      writeRows($('support-history-body'), (supportResult.data || []).map(function (request) {
        return '<tr><td>' + esc(formatDate(request.created_at)) + '</td><td>' + esc(request.subject) +
          '</td><td><span class="status-label" data-status="' + esc(request.status) + '">' +
          esc(request.status.replace('_', ' ')) + '</span></td></tr>';
      }), 3, 'You have not sent any support requests yet.');
    }
  }

  function programName(profile) {
    var program = profile.programs;
    if (!program) return 'Program to be confirmed';
    return (program.code ? program.code + ' · ' : '') + program.name;
  }

  async function loadProfile(user) {
    var result = await supabaseClient
      .from('student_profiles')
      .select('user_id, student_number, full_name, age, year_level, academic_year, status, program_id, programs(code, name)')
      .eq('user_id', user.id)
      .maybeSingle();
    if (result.error) throw result.error;
    if (!result.data) {
      throw new Error('Your account profile is not available. Contact the college administrator.');
    }

    currentUser = user;
    currentProfile = result.data;
    $('auth-view').hidden = true;
    $('portal-view').hidden = false;
    $('student-name-display').textContent = result.data.full_name;
    $('student-name-display').hidden = false;
    $('btn-logout').hidden = false;

    if (result.data.status !== 'active') {
      $('portal-content').hidden = true;
      $('pending-view').hidden = false;
      return;
    }

    $('pending-view').hidden = true;
    $('portal-content').hidden = false;
    $('dashboard-student-name').textContent = result.data.full_name;
    $('dashboard-program-line').textContent = programName(result.data) + ' · Year ' + result.data.year_level;
    $('summary-program').textContent = programName(result.data);
    $('summary-year').textContent = 'Year ' + result.data.year_level;
    $('dashboard-academic-year').textContent = result.data.academic_year;
    $('profile-name').textContent = result.data.full_name;
    $('profile-student-number').textContent = result.data.student_number || 'Pending assignment';
    $('profile-email').textContent = user.email || '';
    $('profile-program').textContent = programName(result.data);
    $('profile-year').textContent = 'Year ' + result.data.year_level;
    $('profile-academic-year').textContent = result.data.academic_year;
    $('profile-age').textContent = result.data.age || '—';
    var initial = result.data.full_name.trim().charAt(0).toUpperCase();
    $('student-monogram').textContent = initial || 'S';
    setPage('dashboard');
  }

  async function loadIdentity(user) {
    var roleResult = await supabaseClient
      .from('admin_users')
      .select('role')
      .eq('user_id', user.id)
      .maybeSingle();
    if (roleResult.error) throw roleResult.error;
    if (roleResult.data) {
      currentUser = user;
      currentProfile = null;
      currentRole = roleResult.data.role;
      $('auth-view').hidden = true;
      $('portal-view').hidden = false;
      $('portal-content').hidden = true;
      $('pending-view').hidden = true;
      $('admin-content').hidden = false;
      $('student-name-display').textContent = user.email || 'Administrator';
      $('student-name-display').hidden = false;
      $('btn-logout').hidden = false;
      setAdminPage('dashboard');
      return;
    }
    currentRole = 'student';
    $('admin-content').hidden = true;
    await loadProfile(user);
  }

  function programLabel(program) {
    if (!program) return '—';
    return (program.code ? program.code + ' · ' : '') + (program.name || '');
  }

  async function adminProfiles(status) {
    var query = supabaseClient
      .from('student_profiles')
      .select('user_id, student_number, full_name, age, email, year_level, academic_year, status, created_at, programs(code, name)')
      .order('created_at', { ascending: false });
    if (status) query = query.eq('status', status);
    var result = await query;
    if (result.error) throw result.error;
    return result.data || [];
  }

  function studentNumberInput(profile) {
    return '<input class="student-number-input" type="text" maxlength="64" autocomplete="off" aria-label="Student ID for ' +
      esc(profile.full_name) + '" placeholder="Assign student ID" value="' + esc(profile.student_number || '') +
      '" data-student-number-user="' + esc(profile.user_id) + '">';
  }

  function profileAction(profile) {
    var saveStudentNumber = '<button class="button button-small button-outline" type="button" data-admin-action="save-student-number" data-id="' +
      esc(profile.user_id) + '">Save ID</button>';
    if (profile.status === 'pending') {
      return '<button class="button button-small button-primary" type="button" data-admin-action="approve-student" data-id="' +
        esc(profile.user_id) + '">Approve</button> <button class="button button-small button-outline" type="button" data-admin-action="suspend-student" data-id="' +
        esc(profile.user_id) + '">Decline</button> ' + saveStudentNumber;
    }
    return saveStudentNumber + ' <button class="button button-small button-outline" type="button" data-admin-action="' +
      (profile.status === 'active' ? 'suspend-student' : 'approve-student') + '" data-id="' +
      esc(profile.user_id) + '">' + (profile.status === 'active' ? 'Suspend' : 'Reactivate') + '</button>';
  }

  function renderAdminRequests(target, profiles, detailed) {
    var rows = profiles.map(function (profile) {
      if (detailed) {
        return '<tr><td>' + esc(profile.full_name) + '</td><td>' + studentNumberInput(profile) +
          '</td><td>' + esc(profile.email) + '</td><td>' + esc(profile.age || '—') + '</td><td>' + esc(programLabel(profile.programs)) +
          '</td><td>' + esc(profile.year_level) + '</td><td>' + esc(profile.academic_year) +
          '</td><td>' + esc(formatDate(profile.created_at)) + '</td><td>' + profileAction(profile) + '</td></tr>';
      }
      return '<tr><td>' + esc(profile.full_name) + '</td><td>' + esc(profile.student_number || 'Unassigned') +
        '</td><td>' + esc(programLabel(profile.programs)) + '</td><td>' + esc(profile.year_level) +
        '</td><td>' + esc(formatDate(profile.created_at)) +
        '</td><td><button class="button button-small button-outline" type="button" data-admin-page="requests">Review request</button></td></tr>';
    });
    writeRows(target, rows, detailed ? 9 : 6, 'There are no pending enrollment requests.');
  }

  function fillOptions(selectId, options, placeholder, labelFn) {
    var select = $(selectId);
    select.innerHTML = '<option value="">' + esc(placeholder) + '</option>' + options.map(function (item) {
      return '<option value="' + esc(item.id) + '">' + esc(labelFn(item)) + '</option>';
    }).join('');
  }

  async function adminPrograms() {
    var result = await supabaseClient.from('programs')
      .select('id, code, name, is_active')
      .order('name');
    if (result.error) throw result.error;
    return result.data || [];
  }

  async function adminSubjects() {
    var result = await supabaseClient.from('subjects')
      .select('id, code, title, units, program_id, year_level, academic_year, term, instructor, programs(code, name)')
      .order('code');
    if (result.error) throw result.error;
    return result.data || [];
  }

  async function loadAdminPage(name) {
    if (name === 'dashboard') {
      var counts = await Promise.all([
        supabaseClient.from('student_profiles').select('user_id', { count: 'exact', head: true }).eq('status', 'pending'),
        supabaseClient.from('student_profiles').select('user_id', { count: 'exact', head: true }).eq('status', 'active'),
        supabaseClient.from('programs').select('id', { count: 'exact', head: true })
      ]);
      counts.forEach(function (result) { if (result.error) throw result.error; });
      $('admin-pending-count').textContent = String(counts[0].count || 0);
      $('admin-active-count').textContent = String(counts[1].count || 0);
      $('admin-program-count').textContent = String(counts[2].count || 0);
      var pending = await adminProfiles('pending');
      renderAdminRequests($('admin-dashboard-requests'), pending.slice(0, 6), false);
    } else if (name === 'requests') {
      renderAdminRequests($('admin-requests-body'), await adminProfiles('pending'), true);
    } else if (name === 'students') {
      var profiles = await adminProfiles();
      var search = $('admin-student-query').value.trim().toLocaleLowerCase();
      if (search) {
        profiles = profiles.filter(function (profile) {
          return (profile.full_name + ' ' + (profile.student_number || '')).toLocaleLowerCase().indexOf(search) >= 0;
        });
      }
      writeRows($('admin-students-body'), profiles.map(function (profile) {
        return '<tr><td>' + esc(profile.full_name) + '</td><td>' + studentNumberInput(profile) +
          '</td><td>' + esc(profile.age || '—') + '</td><td>' + esc(programLabel(profile.programs)) +
          '</td><td>' + esc(profile.year_level) + '</td><td>' + esc(profile.status) +
          '</td><td>' + profileAction(profile) + '</td></tr>';
      }), 7, 'No student records match your search.');
    } else if (name === 'programs') {
      var programs = await adminPrograms();
      writeRows($('admin-programs-body'), programs.map(function (program) {
        return '<tr><td>' + esc(program.code) + '</td><td>' + esc(program.name) + '</td><td>' +
          (program.is_active ? 'Active' : 'Hidden') + '</td><td><button class="button button-small button-outline" type="button" data-admin-action="toggle-program" data-id="' +
          esc(program.id) + '" data-active="' + String(program.is_active) + '">' +
          (program.is_active ? 'Hide from signup' : 'Show in signup') + '</button></td></tr>';
      }), 4, 'No programs have been added yet.');
    } else if (name === 'subjects') {
      var subjects = await adminSubjects();
      var activePrograms = (await adminPrograms()).filter(function (program) { return program.is_active; });
      fillOptions('subject-program', activePrograms, 'Select a program', function (item) { return programLabel(item); });
      writeRows($('admin-subjects-body'), subjects.map(function (subject) {
        return '<tr><td>' + esc(subject.code) + '</td><td>' + esc(subject.title) + '</td><td>' +
          esc(programLabel(subject.programs)) + '</td><td>' + esc(subject.year_level) + '</td><td>' +
          esc(subject.academic_year) + '</td><td>' + esc(subject.term) + '</td></tr>';
      }), 6, 'No subjects have been added yet.');
    } else if (name === 'schedules') {
      var scheduleData = await supabaseClient.from('class_schedules')
        .select('id, day_of_week, start_time, end_time, room, instructor, subjects(code, title)')
        .order('day_of_week').order('start_time');
      if (scheduleData.error) throw scheduleData.error;
      var allSubjects = await adminSubjects();
      fillOptions('schedule-subject', allSubjects, 'Select a subject', function (item) {
        return item.code + ' · ' + item.title;
      });
      writeRows($('admin-schedules-body'), (scheduleData.data || []).map(function (meeting) {
        var subject = meeting.subjects || {};
        return '<tr><td>' + esc(meeting.day_of_week) + '</td><td>' + esc(meeting.start_time.slice(0, 5)) +
          '–' + esc(meeting.end_time.slice(0, 5)) + '</td><td>' + esc(subject.code + ' · ' + subject.title) +
          '</td><td>' + esc(meeting.room) + '</td><td>' + esc(meeting.instructor) +
          '</td><td><button class="button button-small button-outline" type="button" data-admin-action="delete-schedule" data-id="' +
          esc(meeting.id) + '">Remove</button></td></tr>';
      }), 6, 'No class meetings have been added yet.');
    } else if (name === 'enrollments') {
      var enrollmentData = await supabaseClient.from('enrollments')
        .select('id, grade, student_profiles(full_name, student_number), subjects(code, title)')
        .order('created_at', { ascending: false });
      if (enrollmentData.error) throw enrollmentData.error;
      var activeProfiles = (await adminProfiles()).filter(function (profile) { return profile.status === 'active'; });
      var enrollmentSubjects = await adminSubjects();
      fillOptions('enrollment-student', activeProfiles, 'Select an active student', function (item) {
        return item.full_name + ' · ' + item.student_number;
      });
      fillOptions('enrollment-subject', enrollmentSubjects, 'Select a subject', function (item) {
        return item.code + ' · ' + item.title;
      });
      writeRows($('admin-enrollments-body'), (enrollmentData.data || []).map(function (enrollment) {
        var student = enrollment.student_profiles || {};
        var subject = enrollment.subjects || {};
        return '<tr><td>' + esc(student.full_name + ' · ' + student.student_number) + '</td><td>' +
          esc(subject.code + ' · ' + subject.title) + '</td><td><input class="grade-input" aria-label="Grade for ' +
          esc(subject.code) + '" maxlength="24" value="' + esc(enrollment.grade) + '" data-grade-id="' +
          esc(enrollment.id) + '"></td><td><button class="button button-small button-primary" type="button" data-admin-action="save-grade" data-id="' +
          esc(enrollment.id) + '">Save grade</button></td></tr>';
      }), 4, 'No students are enrolled in subjects yet.');
    } else if (name === 'attendance') {
      var attendanceRows = await supabaseClient.from('attendance_records')
        .select('id, attendance_date, status, note, student_profiles(full_name, student_number), subjects(code, title)')
        .order('attendance_date', { ascending: false });
      if (attendanceRows.error) throw attendanceRows.error;
      var activeAttendanceProfiles = (await adminProfiles()).filter(function (profile) { return profile.status === 'active'; });
      var attendanceSubjects = await adminSubjects();
      fillOptions('attendance-student', activeAttendanceProfiles, 'Select an active student', function (item) {
        return item.full_name + ' · ' + item.student_number;
      });
      fillOptions('attendance-subject', attendanceSubjects, 'Select a subject', function (item) {
        return item.code + ' · ' + item.title;
      });
      writeRows($('admin-attendance-body'), (attendanceRows.data || []).map(function (record) {
        var student = record.student_profiles || {};
        var subject = record.subjects || {};
        return '<tr><td>' + esc(formatDateOnly(record.attendance_date)) + '</td><td>' +
          esc(student.full_name + ' · ' + student.student_number) + '</td><td>' +
          esc(subject.code + ' · ' + subject.title) + '</td><td>' + esc(record.status) + '</td><td>' +
          esc(record.note || '—') + '</td></tr>';
      }), 5, 'No attendance records have been added yet.');
      if (!$('attendance-date').value) {
        var today = new Date();
        $('attendance-date').value = today.getFullYear() + '-' +
          ('0' + (today.getMonth() + 1)).slice(-2) + '-' + ('0' + today.getDate()).slice(-2);
      }
    } else if (name === 'calendar') {
      var calendarRows = await supabaseClient.from('calendar_events')
        .select('id, title, event_date, program_id, year_level, programs(code, name)')
        .order('event_date');
      if (calendarRows.error) throw calendarRows.error;
      var calendarPrograms = await adminPrograms();
      fillOptions('calendar-program', calendarPrograms, 'All programs', function (item) { return programLabel(item); });
      writeRows($('admin-calendar-body'), (calendarRows.data || []).map(function (item) {
        var target = programLabel(item.programs);
        if (item.year_level) target += ' · Year ' + item.year_level;
        return '<tr><td>' + esc(formatDateOnly(item.event_date)) + '</td><td>' + esc(item.title) +
          '</td><td>' + esc(target) + '</td><td><button class="button button-small button-danger" type="button" data-admin-action="delete-calendar-event" data-id="' +
          esc(item.id) + '">Remove</button></td></tr>';
      }), 4, 'No calendar events have been added yet.');
    } else if (name === 'announcements') {
      var announcementData = await supabaseClient.from('announcements')
        .select('id, title, published_at, year_level, programs(code, name)')
        .order('created_at', { ascending: false });
      if (announcementData.error) throw announcementData.error;
      var announcementPrograms = await adminPrograms();
      fillOptions('announcement-program', announcementPrograms, 'All programs', function (item) { return programLabel(item); });
      writeRows($('admin-announcements-body'), (announcementData.data || []).map(function (announcement) {
        var target = programLabel(announcement.programs);
        if (announcement.year_level) target += ' · Year ' + announcement.year_level;
        return '<tr><td>' + esc(announcement.title) + '</td><td>' + esc(target) + '</td><td>' +
          (announcement.published_at ? 'Published' : 'Draft') + '</td><td><button class="button button-small button-outline" type="button" data-admin-action="toggle-announcement" data-id="' +
          esc(announcement.id) + '" data-published="' + String(Boolean(announcement.published_at)) + '">' +
          (announcement.published_at ? 'Unpublish' : 'Publish') + '</button></td></tr>';
      }), 4, 'No announcements have been created yet.');
    } else if (name === 'support') {
      var supportData = await supabaseClient.from('support_requests')
        .select('id, subject, message, status, student_profiles(full_name, student_number)')
        .order('created_at', { ascending: false });
      if (supportData.error) throw supportData.error;
      writeRows($('admin-support-body'), (supportData.data || []).map(function (request) {
        var student = request.student_profiles || {};
        return '<tr><td>' + esc(student.full_name + ' · ' + student.student_number) + '</td><td>' +
          esc(request.subject) + '</td><td class="support-message-cell">' + esc(request.message) + '</td><td>' +
          esc(request.status.replace('_', ' ')) + '</td><td><select aria-label="Update support request status" data-support-id="' +
          esc(request.id) + '"><option value="open"' + (request.status === 'open' ? ' selected' : '') +
          '>Open</option><option value="in_progress"' + (request.status === 'in_progress' ? ' selected' : '') +
          '>In progress</option><option value="resolved"' + (request.status === 'resolved' ? ' selected' : '') +
          '>Resolved</option></select></td></tr>';
      }), 5, 'There are no support requests.');
    }
  }

  async function runAdminMutation(action, id, element) {
    var result;
    if (action === 'approve-student' || action === 'suspend-student') {
      var studentNumberInput = document.querySelector('[data-student-number-user="' + id + '"]');
      var studentNumber = studentNumberInput ? studentNumberInput.value.trim() : '';
      if (action === 'approve-student' && !studentNumber) {
        setNotice('admin-message', 'Assign a student ID before approving this student.', 'error');
        if (studentNumberInput) studentNumberInput.focus();
        return;
      }
      result = await supabaseClient.from('student_profiles')
        .update(action === 'approve-student'
          ? { status: 'active', student_number: studentNumber }
          : { status: 'suspended' })
        .eq('user_id', id);
    } else if (action === 'save-student-number') {
      var numberInput = document.querySelector('[data-student-number-user="' + id + '"]');
      var assignedNumber = numberInput ? numberInput.value.trim() : '';
      if (!assignedNumber) {
        setNotice('admin-message', 'Enter a student ID before saving.', 'error');
        if (numberInput) numberInput.focus();
        return;
      }
      result = await supabaseClient.from('student_profiles')
        .update({ student_number: assignedNumber })
        .eq('user_id', id);
    } else if (action === 'toggle-program') {
      result = await supabaseClient.from('programs')
        .update({ is_active: element.dataset.active !== 'true' })
        .eq('id', id);
    } else if (action === 'delete-schedule') {
      if (!window.confirm('Remove this class meeting?')) return;
      result = await supabaseClient.from('class_schedules').delete().eq('id', id);
    } else if (action === 'delete-calendar-event') {
      if (!window.confirm('Remove this academic calendar event?')) return;
      result = await supabaseClient.from('calendar_events').delete().eq('id', id);
    } else if (action === 'save-grade') {
      var gradeInput = document.querySelector('[data-grade-id="' + id + '"]');
      result = await supabaseClient.from('enrollments')
        .update({ grade: gradeInput.value.trim() || null })
        .eq('id', id);
    } else if (action === 'toggle-announcement') {
      result = await supabaseClient.from('announcements')
        .update({ published_at: element.dataset.published === 'true' ? null : new Date().toISOString() })
        .eq('id', id);
    } else {
      return;
    }
    if (result.error) throw result.error;
    setAdminPage(document.querySelector('.admin-page:not([hidden])').id.replace('admin-page-', ''));
    setNotice('admin-message', 'Changes saved.', 'info');
  }

  async function handleAdminForm(event) {
    event.preventDefault();
    if (!isAdmin()) return;
    var form = event.currentTarget;
    var payload;
    var table;
    if (form.id === 'admin-program-form') {
      table = 'programs';
      payload = { code: $('program-code').value.trim().toUpperCase(), name: $('program-name').value.trim() };
    } else if (form.id === 'admin-subject-form') {
      table = 'subjects';
      payload = {
        code: $('subject-code').value.trim().toUpperCase(),
        title: $('subject-title').value.trim(),
        program_id: $('subject-program').value,
        year_level: Number($('subject-year-level').value),
        academic_year: $('subject-academic-year').value.trim(),
        term: $('subject-term').value.trim(),
        units: Number($('subject-units').value),
        instructor: $('subject-instructor').value.trim() || null
      };
    } else if (form.id === 'admin-schedule-form') {
      table = 'class_schedules';
      payload = {
        subject_id: $('schedule-subject').value,
        day_of_week: $('schedule-day').value,
        start_time: $('schedule-start').value,
        end_time: $('schedule-end').value,
        room: $('schedule-room').value.trim() || null,
        instructor: $('schedule-instructor').value.trim() || null
      };
    } else if (form.id === 'admin-enrollment-form') {
      table = 'enrollments';
      payload = { student_id: $('enrollment-student').value, subject_id: $('enrollment-subject').value };
    } else if (form.id === 'admin-attendance-form') {
      table = 'attendance_records';
      payload = {
        student_id: $('attendance-student').value,
        subject_id: $('attendance-subject').value,
        attendance_date: $('attendance-date').value,
        status: $('attendance-status').value,
        note: $('attendance-note').value.trim() || null
      };
    } else if (form.id === 'admin-calendar-form') {
      table = 'calendar_events';
      payload = {
        title: $('calendar-title').value.trim(),
        description: $('calendar-description').value.trim(),
        event_date: $('calendar-date').value,
        program_id: $('calendar-program').value || null,
        year_level: $('calendar-year-level').value ? Number($('calendar-year-level').value) : null
      };
    } else if (form.id === 'admin-announcement-form') {
      table = 'announcements';
      payload = {
        title: $('announcement-title').value.trim(),
        body: $('announcement-body').value.trim(),
        program_id: $('announcement-program').value || null,
        year_level: $('announcement-year-level').value ? Number($('announcement-year-level').value) : null,
        published_at: $('announcement-publish').checked ? new Date().toISOString() : null
      };
    } else {
      return;
    }

    var button = form.querySelector('[type="submit"]');
    button.disabled = true;
    setNotice('admin-message', '', 'info');
    try {
      var result = table === 'attendance_records'
        ? await supabaseClient.from(table).upsert(payload, { onConflict: 'student_id,subject_id,attendance_date' })
        : await supabaseClient.from(table).insert(payload);
      if (result.error) throw result.error;
      form.reset();
      var currentPage = document.querySelector('.admin-page:not([hidden])').id.replace('admin-page-', '');
      setAdminPage(currentPage);
      setNotice('admin-message', 'Changes saved.', 'info');
      if (table === 'programs') await loadPrograms();
    } catch (error) {
      console.error('Admin record could not be saved.', error);
      setNotice('admin-message', error.message || 'The record could not be saved. Check the fields and try again.', 'error');
    } finally {
      button.disabled = false;
    }
  }

  async function loadPrograms() {
    if (!supabaseClient) return;
    var result = await supabaseClient
      .from('programs')
      .select('id, code, name')
      .eq('is_active', true)
      .order('name');
    if (result.error) throw result.error;

    var select = $('signup-program');
    select.innerHTML = '<option value="">Select your program</option>' + result.data.map(function (program) {
      return '<option value="' + esc(program.id) + '">' +
        esc(program.code ? program.code + ' · ' + program.name : program.name) + '</option>';
    }).join('');
    if (!result.data.length) {
      select.innerHTML = '<option value="">Programs are not configured yet</option>';
    }
  }

  function showSetupMessage() {
    setNotice(
      'auth-message',
      'Setup required: add your Supabase project URL and publishable anon key to supabase-config.js. No sign-in or enrollment requests can be submitted until it is configured.',
      'warning'
    );
  }

  async function handleLogin(event) {
    event.preventDefault();
    if (!supabaseClient) {
      showSetupMessage();
      $('login-password').value = '';
      return;
    }
    var button = $('login-form').querySelector('[type="submit"]');
    button.disabled = true;
    setNotice('auth-message', '', 'info');
    try {
      var result = await supabaseClient.auth.signInWithPassword({
        email: $('login-email').value.trim(),
        password: $('login-password').value
      });
      $('login-password').value = '';
      if (result.error) throw result.error;
      await loadIdentity(result.data.user);
    } catch (error) {
      console.error('Sign-in failed.', error);
      setNotice('auth-message', error.message || 'Sign-in failed. Check your details and try again.', 'error');
    } finally {
      button.disabled = false;
    }
  }

  async function handleResetPassword(event) {
    event.preventDefault();
    if (!supabaseClient) {
      showSetupMessage();
      return;
    }
    var button = $('reset-form').querySelector('[type="submit"]');
    button.disabled = true;
    setNotice('auth-message', '', 'info');
    try {
      var result = await supabaseClient.auth.resetPasswordForEmail($('reset-email').value.trim(), {
        redirectTo: window.location.origin + window.location.pathname
      });
      if (result.error) throw result.error;
      setNotice('auth-message', 'If an account exists for that email, a password reset link is on its way.', 'info');
    } catch (error) {
      console.error('Password reset email could not be sent.', error);
      setNotice('auth-message', error.message || 'The reset link could not be sent. Please try again.', 'error');
    } finally {
      button.disabled = false;
    }
  }

  async function handleUpdatePassword(event) {
    event.preventDefault();
    var password = $('new-password').value;
    if (password !== $('new-password-confirm').value) {
      setNotice('auth-message', 'The passwords do not match.', 'error');
      $('new-password-confirm').focus();
      return;
    }
    var button = $('update-password-form').querySelector('[type="submit"]');
    button.disabled = true;
    setNotice('auth-message', '', 'info');
    try {
      var result = await supabaseClient.auth.updateUser({ password: password });
      $('new-password').value = '';
      $('new-password-confirm').value = '';
      if (result.error) throw result.error;
      isPasswordRecovery = false;
      await loadIdentity(result.data.user);
      setNotice(currentRole === 'admin' || currentRole === 'registrar' ? 'admin-message' : 'portal-message', 'Your password has been updated.', 'info');
    } catch (error) {
      console.error('Password update failed.', error);
      setNotice('auth-message', error.message || 'Your password could not be updated. Request a new reset link and try again.', 'error');
    } finally {
      button.disabled = false;
    }
  }

  async function handleSignup(event) {
    event.preventDefault();
    var password = $('signup-password').value;
    var confirmPassword = $('signup-password-confirm').value;
    if (password !== confirmPassword) {
      setNotice('auth-message', 'The passwords do not match.', 'error');
      $('signup-password-confirm').focus();
      return;
    }
    if (!supabaseClient) {
      showSetupMessage();
      $('signup-password').value = '';
      $('signup-password-confirm').value = '';
      return;
    }

    var button = $('signup-form').querySelector('[type="submit"]');
    button.disabled = true;
    setNotice('auth-message', '', 'info');
    try {
      var result = await supabaseClient.auth.signUp({
        email: $('signup-email').value.trim(),
        password: password,
        options: {
          data: {
            first_name: $('signup-first-name').value.trim(),
            middle_name: $('signup-middle-name').value.trim(),
            last_name: $('signup-last-name').value.trim(),
            age: Number($('signup-age').value),
            program_id: $('signup-program').value,
            year_level: Number($('signup-year-level').value),
            academic_year: $('signup-academic-year').value.trim()
          }
        }
      });
      $('signup-password').value = '';
      $('signup-password-confirm').value = '';
      if (result.error) throw result.error;
      $('signup-form').reset();
      setAuthMode('login');
      setNotice(
        'auth-message',
        'Check your college email to confirm the account. Student records remain locked until staff verifies your enrollment.',
        'info'
      );
      if (result.data.session) await loadIdentity(result.data.user);
    } catch (error) {
      console.error('Enrollment request failed.', error);
      setNotice('auth-message', error.message || 'The enrollment request could not be submitted.', 'error');
    } finally {
      button.disabled = false;
    }
  }

  async function handleCourseAction(button) {
    if (!supabaseClient || !currentUser || currentProfile.status !== 'active') return;
    var subjectId = button.dataset.courseId;
    var isDrop = button.dataset.courseAction === 'drop';
    button.disabled = true;
    setNotice('courses-message', '', 'info');
    try {
      var result = isDrop
        ? await supabaseClient.from('enrollments')
            .delete()
            .eq('student_id', currentUser.id)
            .eq('subject_id', subjectId)
        : await supabaseClient.from('enrollments').insert({
            student_id: currentUser.id,
            subject_id: subjectId
          });
      if (result.error) throw result.error;
      await loadPage('courses');
      setNotice('courses-message', isDrop ? 'You dropped the course.' : 'Course registration successful.', 'info');
    } catch (error) {
      console.error('Course registration could not be changed.', error);
      setNotice('courses-message', error.message || 'The course could not be updated. Please try again.', 'error');
      button.disabled = false;
    }
  }

  async function handleSupport(event) {
    event.preventDefault();
    if (!supabaseClient || !currentUser || currentProfile.status !== 'active') return;
    var button = $('support-form').querySelector('[type="submit"]');
    button.disabled = true;
    setNotice('support-message', '', 'info');
    try {
      var result = await supabaseClient.from('support_requests').insert({
        student_id: currentUser.id,
        subject: $('support-subject').value.trim(),
        message: $('support-body').value.trim()
      });
      if (result.error) throw result.error;
      $('support-form').reset();
      await loadPage('support');
      setNotice('support-message', 'Your request was sent to student services.', 'info');
    } catch (error) {
      console.error('Support request failed.', error);
      setNotice('support-message', 'Your request could not be sent. Please try again later.', 'error');
    } finally {
      button.disabled = false;
    }
  }

  async function handleSignout() {
    if (!supabaseClient) return;
    var result = await supabaseClient.auth.signOut();
    if (result.error) {
      console.error('Sign-out failed.', result.error);
      setNotice('portal-message', 'Sign-out failed. Please try again.', 'error');
      return;
    }
    currentUser = null;
    currentProfile = null;
    currentRole = null;
    isPasswordRecovery = false;
    $('portal-view').hidden = true;
    $('portal-content').hidden = false;
    $('pending-view').hidden = true;
    $('admin-content').hidden = true;
    $('student-name-display').hidden = true;
    $('btn-logout').hidden = true;
    $('auth-view').hidden = false;
    setAuthMode('login');
  }

  async function init() {
    clearLegacySampleData();
    var institutionName = config.institutionName || 'Your College';
    $('institution-name').textContent = institutionName;
    document.title = institutionName + ' | Student Portal';

    document.querySelectorAll('[data-auth-mode]').forEach(function (button) {
      button.addEventListener('click', function () {
        setAuthMode(button.getAttribute('data-auth-mode'));
      });
    });
    $('login-form').addEventListener('submit', handleLogin);
    $('signup-form').addEventListener('submit', handleSignup);
    $('reset-form').addEventListener('submit', handleResetPassword);
    $('update-password-form').addEventListener('submit', handleUpdatePassword);
    $('show-reset-form').addEventListener('click', showResetForm);
    document.querySelectorAll('[data-return-login]').forEach(function (button) {
      button.addEventListener('click', function () { setAuthMode('login'); });
    });
    $('support-form').addEventListener('submit', handleSupport);
    $('btn-logout').addEventListener('click', function () {
      handleSignout().catch(function (error) {
        console.error('Sign-out failed.', error);
        setNotice('portal-message', 'Sign-out failed. Please try again.', 'error');
      });
    });
    document.querySelectorAll('[data-page]').forEach(function (button) {
      button.addEventListener('click', function () { setPage(button.getAttribute('data-page')); });
    });
    document.querySelectorAll('[data-page-link]').forEach(function (button) {
      button.addEventListener('click', function () { setPage(button.getAttribute('data-page-link')); });
    });
    document.querySelectorAll('[data-admin-page]').forEach(function (button) {
      button.addEventListener('click', function () { setAdminPage(button.getAttribute('data-admin-page')); });
    });
    $('course-catalog').addEventListener('click', function (event) {
      var button = event.target.closest('[data-course-action]');
      if (button) handleCourseAction(button);
    });
    $('admin-content').addEventListener('click', function (event) {
      var button = event.target.closest('[data-admin-action]');
      if (button) {
        runAdminMutation(button.dataset.adminAction, button.dataset.id, button).catch(function (error) {
          console.error('Admin change failed.', error);
          setNotice('admin-message', error.message || 'The change could not be saved.', 'error');
        });
      }
    });
    ['admin-program-form', 'admin-subject-form', 'admin-schedule-form', 'admin-enrollment-form', 'admin-attendance-form', 'admin-calendar-form', 'admin-announcement-form']
      .forEach(function (id) { $(id).addEventListener('submit', handleAdminForm); });
    $('admin-student-search').addEventListener('submit', function (event) {
      event.preventDefault();
      loadAdminPage('students').catch(function (error) {
        console.error('Student search failed.', error);
        setNotice('admin-message', 'Student records could not be searched.', 'error');
      });
    });
    $('admin-support-body').addEventListener('change', function (event) {
      var select = event.target.closest('[data-support-id]');
      if (!select) return;
      supabaseClient.from('support_requests')
        .update({ status: select.value })
        .eq('id', select.dataset.supportId)
        .then(async function (result) {
          if (result.error) throw result.error;
          await loadAdminPage('support');
          setNotice('admin-message', 'Support request updated.', 'info');
        })
        .catch(function (error) {
          console.error('Support request update failed.', error);
          setNotice('admin-message', error.message || 'Support request could not be updated.', 'error');
        });
    });

    if (!config.url || !config.anonKey) {
      showSetupMessage();
      return;
    }
    if (!window.supabase || typeof window.supabase.createClient !== 'function') {
      setNotice('auth-message', 'The Supabase client library did not load. Check your network connection and reload.', 'error');
      return;
    }

    supabaseClient = window.supabase.createClient(config.url, config.anonKey);
    supabaseClient.auth.onAuthStateChange(function (event) {
      if (event === 'PASSWORD_RECOVERY') {
        isPasswordRecovery = true;
        showPasswordUpdateForm();
      }
    });
    try {
      await loadPrograms();
      var sessionResult = await supabaseClient.auth.getSession();
      if (sessionResult.error) throw sessionResult.error;
      if (sessionResult.data.session && !isPasswordRecovery) await loadIdentity(sessionResult.data.session.user);
    } catch (error) {
      console.error('Portal initialization failed.', error);
      setNotice('auth-message', error.message || 'The portal could not connect to Supabase.', 'error');
    }
  }

  init().catch(function (error) {
    console.error('Portal initialization failed.', error);
    setNotice('auth-message', 'The portal could not start. Reload the page or contact the administrator.', 'error');
  });
})();
