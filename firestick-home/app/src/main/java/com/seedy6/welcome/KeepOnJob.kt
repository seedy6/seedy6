package com.seedy6.welcome

import android.app.job.JobInfo
import android.app.job.JobParameters
import android.app.job.JobScheduler
import android.app.job.JobService
import android.content.ComponentName
import android.content.Context
import android.os.Handler
import android.os.Looper

/**
 * Fire OS can switch the Home-button redirect off without telling anyone (after an update, or when it
 * stops the app), and then nothing brings Welcome Home back until the app is opened by hand. This job
 * runs about every 15 minutes, also after a restart, and switches the redirect on again.
 */
class KeepOnJob : JobService() {
    override fun onStartJob(params: JobParameters): Boolean {
        // Give Fire OS a moment to connect the service to this (maybe just started) process before judging it.
        Handler(Looper.getMainLooper()).postDelayed({
            HomeSwitch.repair(this)
            // repair() may switch the service on again a moment later: stay alive until it has.
            Handler(Looper.getMainLooper()).postDelayed({ jobFinished(params, false) }, 3000)
        }, 5000)
        return true
    }

    override fun onStopJob(params: JobParameters) = false

    companion object {
        private const val ID = 1

        fun schedule(context: Context) {
            val scheduler = context.getSystemService(Context.JOB_SCHEDULER_SERVICE) as JobScheduler
            if (scheduler.allPendingJobs.any { it.id == ID }) return
            scheduler.schedule(
                JobInfo.Builder(ID, ComponentName(context, KeepOnJob::class.java))
                    .setPeriodic(15 * 60 * 1000L)
                    .setPersisted(true)
                    .build()
            )
        }
    }
}
