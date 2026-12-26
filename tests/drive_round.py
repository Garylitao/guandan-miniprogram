#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""drive_round.py — 用 wechatide 自动化驱动小程序，把一整局掼蛋自动打完"""
import json, subprocess, sys, time

P = '/Users/lixinyang/guandan-miniprogram'
CLIENT = 'hermes'
LOG = []

def call(args):
    cmd = ['wechatide', '-c', CLIENT] + args
    for _ in range(3):
        r = subprocess.run(cmd, capture_output=True, text=True, timeout=180)
        t = r.stdout
        i = t.find('{')
        if i < 0:
            time.sleep(2); continue
        try:
            d = json.loads(t[i:])
        except Exception:
            time.sleep(2); continue
        res = d.get('result', d)
        if d.get('ok') is False and 'No context found' in str(res):
            time.sleep(3); continue
        return res
    return {'success': False, 'raw': 'repeat-fail'}

def data(path):
    r = call(['automation_page_action', '--project', P, '--action', 'getData', '--data-path', path])
    return r.get('data')

def elem(action, sel, value=None):
    a = ['automation_element_action', '--project', P, '--action', action, '--selector', sel]
    if value is not None:
        a += ['--value', value]
    return call(a)

def log(msg):
    LOG.append(msg)
    print(msg, flush=True)

# 从首页进入牌桌
call(['automation_navigate', '--project', P, '--action', 'reLaunch', '--url', '/pages/index/index'])
time.sleep(2)
call(['automation_navigate', '--project', P, '--action', 'navigateTo', '--url', '/pages/table/table?level=1'])
time.sleep(4)

log('手牌 %s 张，级牌 %s，提示模式 %s' % (data('hand.length'), data('levelCard'), data('hintMode')))

my_turns = 0
for step in range(80):
    if data('over'):
        log('本局结束，共出牌 %d 次' % my_turns)
        break
    if not data('isMyTurn'):
        time.sleep(2)
        continue
    my_turns += 1
    # 请求方案
    elem('tap', '#btn-hint')
    time.sleep(1.6)
    opts = data('options') or []
    if not opts:
        log('第 %d 手：未拿到方案，跳过' % my_turns)
        time.sleep(2); continue
    top = opts[0]
    log('第 %d 手 → 推荐#1: %s' % (my_turns, top.get('title')))
    if top.get('isPass'):
        elem('tap', '#btn-pass')
    else:
        elem('tap', '.sh-opt.best')
        time.sleep(0.8)
        elem('tap', '#btn-play')
    time.sleep(6)

res = data('result')
settle = data('settle')
log('---- 结算 ----')
log('结果: ' + json.dumps(res, ensure_ascii=False)[:400])
log('经验: ' + json.dumps(settle, ensure_ascii=False)[:400])
log('复盘: ' + str(data('reviewText')))
log('准确率: ' + str(data('accuracyText')))
